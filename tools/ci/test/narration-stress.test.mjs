// @ts-check
// Purpose: tests for per-word stress in tools/narration/narrate.mjs: the phoneme rewrite (engine stubbed), the clip cache key,
//          and that a stressed sentence goes through the engine's phonemes while the clip is cached by text + stress.
// Usage: node --test tools/ci/test/narration-stress.test.mjs
// Output: node:test results; the ffmpeg test is skipped when ffmpeg is not on PATH.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clipFile, ensureClips, loadSettings, promoteStress, stressPhonemes, stressPieces, NarrationError } from '../../narration/narrate.mjs';

const settings = loadSettings({});

/** A stand-in engine: phonemes are the lower-cased piece with a mark on every word that has a vowel, so the rewrite is visible. */
function stub() {
  /** @type {string[][]} */ const asked = []; /** @type {string[]} */ const synthed = [];
  /** @type {import('../../narration/narrate.mjs').Engine} */
  const engine = {
    phonemize: texts => { asked.push(texts); return texts.map(t => t.toLowerCase().replace(/[aeiou]/, v => (t.length > 6 ? `ˈ${v}` : `ˌ${v}`))); },
    synth: (ph, out) => { synthed.push(ph); execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=0.5', out]); },
  };
  return { engine, asked, synthed };
}

test('promoteStress: a primary mark stays, a secondary is raised, an unmarked word gets one before its first vowel', () => {
  assert.equal(promoteStress('bˈʌdʒɪt'), 'bˈʌdʒɪt');
  assert.equal(promoteStress('nˌɑːt'), 'nˈɑːt');
  assert.equal(promoteStress('nɑːt'), 'nˈɑːt');
  assert.equal(promoteStress('ʃ'), 'ʃ');
});

test('stressPieces cuts at whole words, case ignored, in text order; an absent or partial word is an error', () => {
  assert.deepEqual(stressPieces('It is NOT a note.', ['not']).map(p => [p.text, p.stressed]), [['It is ', false], ['NOT', true], [' a note.', false]]);
  assert.deepEqual(stressPieces('Per month. Per unit.', ['unit', 'Per']).map(p => p.text), ['Per', ' month. Per ', 'unit', '.']);
  assert.throws(() => stressPieces('A budget.', ['not']), NarrationError);
  assert.throws(() => stressPieces('A knot.', ['not']), /not in the spoken text/);
});

test('stressPhonemes asks the engine for each piece and puts the primary stress on the listed word only', () => {
  const { engine, asked } = stub();
  const out = stressPhonemes(engine, 'It is not a note.', ['not']);
  assert.deepEqual(asked, [['It is', 'not', 'a note.']]);
  assert.equal(out, 'ˌit is nˈot ˈa note.');   // the stub marks the first vowel of the other pieces; only 'not' is promoted to ˈ
});

test('stressPhonemes keeps punctuation next to its word and rejects a stray piece count', () => {
  const { engine } = stub();
  assert.match(stressPhonemes(engine, 'Not per month.', ['Not']), /^nˈot p/);
  assert.match(stressPhonemes(engine, 'So, not now', ['not']), /^s.* nˈot n/);
  assert.throws(() => stressPhonemes({ phonemize: () => ['x'], synth() {} }, 'It is not a note.', ['not']), /different number/);
});

test('the clip name changes with stress and not otherwise; stressless sentences keep their old name', () => {
  const a = { id: 's01', scene: 'x', text: 'It is not a note.' };
  const withStress = { ...a, stress: ['not'] };
  assert.notEqual(clipFile('/d', a, settings), clipFile('/d', withStress, settings));
  assert.notEqual(clipFile('/d', withStress, settings), clipFile('/d', { ...a, stress: ['note'] }, settings));
  assert.equal(clipFile('/d', a, settings), clipFile('/d', { ...a, stress: [] }, settings));
  assert.match(clipFile('/d', a, settings), /\/d\/narration\/s01_[0-9a-f]{8}\.wav$/);
});

const ffmpeg = spawnSync('ffmpeg', ['-version']);
test('a stressed sentence is synthesized from phonemes once and then read from the cache', { skip: ffmpeg.status === 0 ? false : 'ffmpeg not on PATH' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'stress-'));
  try {
    mkdirSync(join(dir, 'narration'));
    const s = [{ id: 's01', scene: 'x', text: 'It is not a note.', stress: ['not'] }];
    const first = stub();
    const r1 = ensureClips(dir, s, settings, first.engine);
    assert.equal(r1.ttsCalls, 1);
    assert.equal(first.synthed.length, 1);
    assert.match(first.synthed[0], /nˈot/);
    assert.ok(existsSync(r1.files.s01));
    assert.ok(r1.durations.s01 > 0.4);
    const second = stub();
    assert.equal(ensureClips(dir, s, settings, second.engine).ttsCalls, 0);
    assert.equal(second.synthed.length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
