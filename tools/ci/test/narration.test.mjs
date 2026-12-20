// @ts-check
// Purpose: unit tests for the narration tool: the clock and captions (pure) and the loudness/silence measure (ffmpeg tones).
// Usage: node --test tools/ci/test/narration.test.mjs
// Output: node:test results; the ffmpeg tests are skipped with a message when ffmpeg is not on PATH.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { layout, measure, loadSettings, hyperframesSpec, writeTiming, closingCardSeconds, NarrationError } from '../../narration/narrate.mjs';

const settings = loadSettings({});
const S = { ...settings, leadIn: 1, tail: 2, gapSentence: 0.25, gapScene: 0.75, captionMaxChars: 20 };

/** @type {import('../../narration/narrate.mjs').Sentence[]} */
const sentences = [
  { id: 'a1', scene: 'one', text: 'Hello there.' },
  { id: 'a2', scene: 'one', text: 'Alpha beta gamma delta epsilon zeta', beats: ['gamma delta'] },
  { id: 'b1', scene: 'two', text: 'A tiny second scene opener. Ok', say: 'A tiny second scene opener, ok' },
  { id: 'b2', scene: 'two', text: 'The end.' },
];
const durations = { a1: 1, a2: 3, b1: 2, b2: 1.5 };

test('defaults come from config/narration.json and a post overrides them', () => {
  assert.equal(settings.loudness_target_lufs, -16);
  assert.equal(settings.true_peak_dbtp, -1.5);
  assert.equal(settings.min_silence_s, 1);
  assert.equal(settings.timingGlobal, 'PVM');
  assert.equal(loadSettings({ voice: 'x', unknown: 1 }).voice, 'x');
  assert.equal('unknown' in loadSettings({ unknown: 1 }), false);
});

test('the TTS call is pinned to the HyperFrames version in config/video.json', () => {
  const pin = JSON.parse(readFileSync(new URL('../../../config/video.json', import.meta.url), 'utf8')).hyperframesVersion;
  assert.match(pin, /^\d+\.\d+\.\d+$/);
  assert.equal(hyperframesSpec(), `hyperframes@${pin}`);
  assert.match(readFileSync(new URL('../../narration/narrate.mjs', import.meta.url), 'utf8'), /\['-y', hyperframesSpec\(\), 'tts'/);
});

test('layout: one clock, a scene gap, the tail, scene boundaries', () => {
  const l = layout(sentences, durations, S);
  assert.equal(l.beats.a1, 1);        // lead-in
  assert.equal(l.beats.a2, 2.25);     // 1 + 1 + gapSentence
  assert.equal(l.beats.b1, 6);        // 2.25 + 3 + 0.25 + (gapScene - gapSentence)
  assert.equal(l.beats.b2, 8.25);     // 6 + 2 + 0.25
  assert.equal(l.total, 11.75);       // 8.25 + 1.5 + tail
  assert.deepEqual(l.scenes.one, { start: 0, end: 5.65 });     // the next scene starts 0.35 before its first sentence
  assert.deepEqual(l.scenes.two, { start: 5.65, end: 11.75 });
});

test('layout: captions split at the character limit and timed by character share', () => {
  const l = layout(sentences, durations, S);
  assert.deepEqual(l.cues.filter(c => c.text === 'Hello there.').length, 1);
  const a2 = l.cues.filter(c => c.start >= 2.25 && c.end <= 5.25);
  assert.deepEqual(a2.map(c => c.text), ['Alpha beta gamma', 'delta epsilon zeta']);
  assert.equal(a2[0].start, 2.25);
  assert.equal(a2.at(-1)?.end, 5.25);
});

test('layout: a two-part split with a stub second half is rebalanced', () => {
  const l = layout([{ id: 'x', scene: 's', text: 'one two three four five six seven eight nine ten' }], { x: 4 }, { ...S, captionMaxChars: 47 });
  assert.deepEqual(l.cues.map(c => c.text), ['one two three four five', 'six seven eight nine ten']);
});

test('layout: a phrase beat is the time its end falls in the sentence', () => {
  const l = layout(sentences, durations, S);
  const text = 'Alpha beta gamma delta epsilon zeta';
  const end = text.indexOf('gamma delta') + 'gamma delta'.length;
  assert.equal(l.beats['a2.1'], +(2.25 + 3 * (end / text.length)).toFixed(3));
});

test('layout: a phrase that is not in the sentence is an error', () => {
  const bad = [{ id: 'a', scene: 's', text: 'Some words here', beats: ['not there'] }];
  assert.throws(() => layout(bad, { a: 2 }, S), NarrationError);
  assert.throws(() => layout(bad, {}, S), /no measured duration/);
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const skip = hasFfmpeg ? false : 'ffmpeg is not on PATH';
if (!hasFfmpeg) console.log('narration measure tests skipped: ffmpeg is not on PATH');
const dir = hasFfmpeg ? mkdtempSync(join(tmpdir(), 'narr-')) : '';
const M = { ...settings, leadIn: 0, tail: 0 };

/** @param {string} name @param {string} filter lavfi source plus filters @returns {string} */
function tone(name, filter) {
  const f = join(dir, name);
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', filter, '-ar', '48000', '-ac', '1', f]);
  assert.equal(r.status, 0, String(r.stderr));
  return f;
}
// a 440 Hz tone at 0 dB, measured once, tells how much gain a target loudness needs
const gainFor = (/** @type {number} */ target) => target - measure(tone('ref.wav', 'sine=frequency=440:duration=5'), M).lufs;

test('measure: a tone at the target loudness passes', { skip }, () => {
  const m = measure(tone('ok.wav', `sine=frequency=440:duration=5,volume=${gainFor(-16)}dB`), M);
  assert.equal(m.pass, true, m.reason);
  assert.ok(Math.abs(m.lufs + 16) <= 1);
  assert.deepEqual(m.silences, []);
  assert.equal(m.reason, '');
});

test('measure: a quiet tone fails on LUFS', { skip }, () => {
  const m = measure(tone('quiet.wav', `sine=frequency=440:duration=5,volume=${gainFor(-30)}dB`), M);
  assert.equal(m.pass, false);
  assert.match(m.reason, /^LUFS/);
});

test('measure: a 2 s gap inside the speech fails on silence', { skip }, () => {
  const g = gainFor(-16);
  const m = measure(tone('gap.wav', `aevalsrc='0.125*sin(2*PI*440*t)*(lt(t,3)+gt(t,5))':d=8:s=48000,volume=${g}dB`), M);
  assert.equal(m.pass, false);
  assert.match(m.reason, /^silence/);
  assert.equal(m.silences.length, 1);
  assert.ok(m.silences[0].end - m.silences[0].start >= 1.9);
});

test('measure: silence in the lead-in and the tail is not counted', { skip }, () => {
  const g = gainFor(-16);
  const f = tone('padded.wav', `aevalsrc='0.125*sin(2*PI*440*t)*gt(t,1.5)*lt(t,6.5)':d=9:s=48000,volume=${g}dB`);
  const m = measure(f, { ...settings, leadIn: 1.5, tail: 2.5 });
  assert.deepEqual(m.silences, []);
});

const PAGE = (call) => `<div id="r" data-composition-id="r" data-start="0" data-duration="1">
<audio id="vo" class="clip" data-start="0" data-duration="2" src="narration.wav"></audio>
<section class="scene" data-duration="5"></section></div>${call ? '<script>SeriesCards.closing(s,m,9)</script>' : ''}`;
const timed = (html, total = 76.874) => {
  const dir = mkdtempSync(join(tmpdir(), 'wt-'));
  writeFileSync(join(dir, 'index.html'), html);
  const sp = join(dir, 'series.json');
  writeFileSync(sp, JSON.stringify({ closingCard: { fadeSec: 0.5, holdSec: 3.0 } }));
  writeTiming(dir, settings, { total }, sp);
  return readFileSync(join(dir, 'index.html'), 'utf8');
};

test('writeTiming: the root gets total + closing card when the page calls SeriesCards.closing', () => {
  const html = timed(PAGE(true));
  assert.match(html, /data-composition-id="r" data-start="0" data-duration="80.374"/);
  assert.match(html, /data-duration="76.874" src="narration.wav"/);
});

test('writeTiming: without the card the root is the total; other durations are untouched', () => {
  const html = timed(PAGE(false));
  assert.match(html, /data-composition-id="r" data-start="0" data-duration="76.874"/);
  assert.match(html, /<section class="scene" data-duration="5">/);
});

test('closingCardSeconds reads fade + hold from the config and refuses a config without them', () => {
  assert.equal(closingCardSeconds(), 3.5);
  const dir = mkdtempSync(join(tmpdir(), 'cc-'));
  writeFileSync(join(dir, 's.json'), '{}');
  assert.throws(() => closingCardSeconds(join(dir, 's.json')), NarrationError);
});
