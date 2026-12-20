// @ts-check
// Purpose: unit tests for the pure detectors inside the theme checks, and for the record helpers.
// Usage: node --test tools/ci/test/
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSlopLint } from '../checks/slop-lint.mjs';
import { findHits } from '../checks/redaction.mjs';
import { findHashtags } from '../checks/no-hashtags.mjs';
import { findVersions } from '../checks/no-version-numbers.mjs';
import { smallFonts } from '../checks/type-size.mjs';
import { dimAsText } from '../checks/dim-tokens.mjs';
import { inCaptionBand } from '../checks/caption-band.mjs';
import { employerTokens } from '../checks/personal-tokens.mjs';
import { remoteLoads } from '../checks/no-cdn.mjs';
import { judgeRecord, limitsFor } from '../checks/render-record.mjs';
import { greyStdDev } from '../render-record.mjs';
import { upsertEntry } from '../judge-record.mjs';
import timingCheck from '../checks/timing-generated.mjs';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('parseSlopLint reads severity, rule and line', () => {
  const out = '\nsubstack-post.md  (900 words)\n  [HIGH] banned-phrase:12 — "delve"\n  [MED] tricolon-density — 4 per 1k\n';
  assert.deepEqual(parseSlopLint(out).map(f => [f.level, f.line]), [['HIGH', 12], ['MED', undefined]]);
});

test('findHits reports every pattern with its line', () => {
  const hits = findHits(`ok\nmet Dana at ${'10.0'}.${'0.1'}`, [
    { label: 'colleague', regex: '\\bdana\\b', flags: 'i' },
    { label: 'IP', regex: '\\b\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}\\b', flags: '' },
  ]);
  assert.deepEqual(hits.map(h => [h.label, h.line]), [['colleague', 2], ['IP', 2]]);
});

test('findHashtags finds tags but not markdown headings or anchors in words', () => {
  assert.deepEqual(findHashtags('Shipping #AI today\nissue#12 is not one').map(h => h.tag), ['#AI']);
});

test('findVersions finds v1.2 and "version 3" but not file names in backticks', () => {
  assert.deepEqual(findVersions('Runbook v3.1 then `Spec_v1_3.md` and version 2'), ['v3.1', 'version 2']);
});

test('smallFonts flags sizes under the floor in CSS and JS', () => {
  assert.deepEqual(smallFonts("a{font-size:12px} b{font-size: 26px} el.style={fontSize:'20px'}", 26).map(s => s.px), [12, 20]);
});

test('dimAsText flags text colour but not background or border colour', () => {
  const css = 'a{color:var(--yz-signal-dim)} b{background-color:var(--yz-rule)} c{border-color:var(--yz-rule)}';
  assert.deepEqual(dimAsText(css).map(d => d.token), ['signal-dim']);
});

test('inCaptionBand flags content placed below y=900', () => {
  assert.deepEqual(inCaptionBand("top:'960px'; top: 880px; top:(1000", 900).map(b => b.y), [960, 1000]);
});

test('employerTokens finds --sa-, --b26- and --academy- tokens only', () => {
  assert.deepEqual(employerTokens('var(--yz-ink) var(--sa-onyx) var(--b26-white)').map(t => t.token), ['--sa-onyx', '--b26-white']);
});

test('remoteLoads finds CDN scripts and stylesheets, not local ones', () => {
  const html = '<script src="vendor/gsap.min.js"></script><script src="https://cdn.x/gsap.js"></script><link href="https://fonts.x/a.css" rel="stylesheet">';
  assert.equal(remoteLoads(html).length, 2);
});

test('judgeRecord passes a fresh record and catches stale or failed ones', () => {
  const rec = { video: 'v.mp4', sha256: 'a', durationSec: 62, compositionSha256: 'h', checks: { frame0NotBlank: true, hasAudio: true } };
  assert.deepEqual(judgeRecord(rec, 'h', { minSec: 30, maxSec: 120 }), []);
  const bad = judgeRecord({ ...rec, durationSec: 200, checks: { frame0NotBlank: false } }, 'other', { minSec: 30, maxSec: 120 });
  assert.equal(bad.length, 3);
});

test('judgeRecord: a hyperframes record needs a passing hyperframes check; a custom record or one with no renderer field is judged as before', () => {
  const P = { minSec: 30, maxSec: 120 };
  const base = { video: 'v.mp4', sha256: 'a', durationSec: 62, compositionSha256: 'h' };
  const ok = { frame0NotBlank: true, hasAudio: true };
  assert.deepEqual(judgeRecord({ ...base, renderer: 'hyperframes', hyperframesPin: '1', checks: { ...ok, hyperframesCheck: true } }, 'h', P), []);
  assert.deepEqual(judgeRecord({ ...base, renderer: 'hyperframes', checks: { ...ok, hyperframesCheck: false } }, 'h', P), ['hyperframes check did not pass for this render']);
  assert.deepEqual(judgeRecord({ ...base, renderer: 'hyperframes', checks: ok }, 'h', P), ['hyperframes check did not pass for this render']);
  assert.deepEqual(judgeRecord({ ...base, renderer: 'custom', checks: ok }, 'h', P), []);
  assert.deepEqual(judgeRecord({ ...base, checks: ok }, 'h', P), [], 'a record written before the gate has no renderer field');
});

test('greyStdDev is near zero for a flat frame and high for text on ink', () => {
  assert.equal(greyStdDev(Buffer.alloc(100, 16)), 0);
  const card = Buffer.alloc(100, 16); card.fill(240, 40, 60);
  assert.ok(greyStdDev(card) > 3);
});

test('upsertEntry replaces the entry for the same rule and keeps others sorted', () => {
  const rec = upsertEntry({ entries: [{ rule: 'R20', pass: false }, { rule: 'R19', pass: true }] }, { rule: 'R20', pass: true });
  assert.deepEqual(rec.entries.map(e => [e.rule, e.pass]), [['R19', true], ['R20', true]]);
});

const TOOL_LINE = '// GENERATED by tools/narration/narrate.mjs from measured TTS audio. Do not hand-edit.\nwindow.PVM = {};\n';
/** @param {Record<string,string>} files a temp composition folder; @returns {{dir:string, root:string}} */
function timingFolder(files) {
  const root = mkdtempSync(join(tmpdir(), 'r14-'));
  const dir = join(root, 'post');
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return { dir, root };
}
const runR14 = ({ dir, root }) => timingCheck.run({ art: { composition: dir }, root });

test('R14 passes timing written by the narration tool when narration/sentences.json exists', () => {
  const f = timingFolder({ 'timing.js': TOOL_LINE, 'narration/sentences.json': '{"sentences":[]}' });
  assert.deepEqual(runR14(f), []);
});

test('R14 fails a narration-tool header with no narration/sentences.json', () => {
  const f = timingFolder({ 'timing.js': TOOL_LINE });
  assert.deepEqual(runR14(f).map(x => x.msg), ['timing.js claims the narration tool but narration/sentences.json is missing']);
});

test('R14 still fails timing with no header and no script', () => {
  const f = timingFolder({ 'timing.js': 'window.PVM = {};\n', 'narration/sentences.json': '{}' });
  assert.match(runR14(f)[0].msg, /no generator script beside it/);
});

test('R14 still passes a generator script beside the timing file', () => {
  const f = timingFolder({ 'timing.js': 'window.T = {};\n', 'build.mjs': "writeFileSync('timing.js', x)" });
  assert.deepEqual(runR14(f), []);
});

test('limitsFor: a post video_max_sec replaces params.maxSec; without it the rule params stand, and judgeRecord honours it', () => {
  const P = { minSec: 30, maxSec: 120 };
  assert.deepEqual(limitsFor(P, { slug: 'a' }), P);
  assert.deepEqual(limitsFor(P, undefined), P);
  assert.deepEqual(limitsFor(P, { slug: 'budgets', video_max_sec: 150 }), { minSec: 30, maxSec: 150 });
  const rec = { video: 'v.mp4', sha256: 'a', durationSec: 140, compositionSha256: 'h', checks: { frame0NotBlank: true, hasAudio: true } };
  assert.deepEqual(judgeRecord(rec, 'h', limitsFor(P, { video_max_sec: 150 })), []);
  assert.deepEqual(judgeRecord(rec, 'h', limitsFor(P, { slug: 'a' })), ['duration 140s outside 30-120s']);
  assert.deepEqual(judgeRecord({ ...rec, durationSec: 151 }, 'h', limitsFor(P, { video_max_sec: 150 })), ['duration 151s outside 30-150s']);
});
