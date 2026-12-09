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
import { judgeRecord } from '../checks/render-record.mjs';
import { greyStdDev } from '../render-record.mjs';
import { upsertEntry } from '../judge-record.mjs';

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

test('greyStdDev is near zero for a flat frame and high for text on ink', () => {
  assert.equal(greyStdDev(Buffer.alloc(100, 16)), 0);
  const card = Buffer.alloc(100, 16); card.fill(240, 40, 60);
  assert.ok(greyStdDev(card) > 3);
});

test('upsertEntry replaces the entry for the same rule and keeps others sorted', () => {
  const rec = upsertEntry({ entries: [{ rule: 'R20', pass: false }, { rule: 'R19', pass: true }] }, { rule: 'R20', pass: true });
  assert.deepEqual(rec.entries.map(e => [e.rule, e.pass]), [['R19', true], ['R20', true]]);
});
