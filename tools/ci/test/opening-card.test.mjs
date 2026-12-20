// @ts-check
// Purpose: tests for R34 (every video opens on the title card with a spoken promise) and for the `opening` post fields.
// Usage: node --test tools/ci/test/*.test.mjs
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { openingProblems, firstSentenceEnd } from '../checks/opening-card.mjs';
import openingCheck from '../checks/opening-card.mjs';
import { validatePosts } from '../lib.mjs';

const OPENING = { title: 'Budgets that hold', promise: 'Here is how I stopped runs from overspending.' };
const HTML = '<script src="shared/post.js"></script><script>SeriesCards.opening(stage, master, 0, 5)</script>';
const SENTENCES = { timingGlobal: 'OPN', sentences: [{ id: 's01', scene: 'a', text: OPENING.promise }, { id: 's02', scene: 'a', text: 'Next.' }] };
const TIMING = { total: 30, beats: { s01: 0.4, s02: 5.2 }, scenes: { a: { start: 0, end: 12 } } };
const ok = { opening: OPENING, indexHtml: HTML, sentences: SENTENCES, timing: TIMING, maxPromiseEndSec: 8 };

test('R34: a video that opens as required has no problems', () => {
  assert.deepEqual(openingProblems(ok), []);
});

test('R34: no opening fields (missing, a blank title or a blank promise) is one problem and stops there', () => {
  for (const o of [undefined, {}, { title: 'T' }, { promise: 'P.' }, { title: ' ', promise: 'P.' }]) {
    const p = openingProblems({ ...ok, opening: o });
    assert.equal(p.length, 1);
    assert.match(p[0], /no opening \{title, promise\}/);
  }
});

test('R34: index.html must load shared/post.js and call SeriesCards.opening', () => {
  assert.deepEqual(openingProblems({ ...ok, indexHtml: '<script>SeriesCards.opening(s,m,0,5)</script>' }), ['index.html does not load shared/post.js']);
  assert.deepEqual(openingProblems({ ...ok, indexHtml: '<script src="shared/post.js"></script>' }), ['index.html never calls SeriesCards.opening']);
});

test('R34: the first narrated sentence must equal the promise (whitespace aside)', () => {
  assert.deepEqual(openingProblems({ ...ok, sentences: { ...SENTENCES, sentences: [{ ...SENTENCES.sentences[0], text: `  ${OPENING.promise} ` }, SENTENCES.sentences[1]] } }), []);
  const p = openingProblems({ ...ok, sentences: { ...SENTENCES, sentences: [{ id: 's01', text: 'Something else.' }, SENTENCES.sentences[1]] } });
  assert.equal(p.length, 1);
  assert.match(p[0], /first narrated sentence is not the promise/);
  assert.match(openingProblems({ ...ok, sentences: null })[0], /no narration\/sentences\.json/);
  assert.match(openingProblems({ ...ok, sentences: { sentences: [] } })[0], /no narration\/sentences\.json/);
});

test('R34: the promise must end by params.maxPromiseEndSec in the timing', () => {
  assert.deepEqual(openingProblems({ ...ok, timing: { ...TIMING, beats: { s01: 0.4, s02: 8 } } }), []);
  const p = openingProblems({ ...ok, timing: { ...TIMING, beats: { s01: 0.4, s02: 8.1 } } });
  assert.match(p[0], /ends at 8\.1s, later than 8s/);
  assert.match(openingProblems({ ...ok, timing: null })[0], /does not say when/);
});

test('R34: firstSentenceEnd uses the second sentence, else the scene end, else the total', () => {
  assert.equal(firstSentenceEnd(SENTENCES, TIMING), 5.2);
  const one = { sentences: [SENTENCES.sentences[0]] };
  assert.equal(firstSentenceEnd(one, TIMING), 12);
  assert.equal(firstSentenceEnd(one, { total: 30, beats: {} }), 30);
  assert.equal(firstSentenceEnd(one, { beats: {} }), null);
});

test('R34: the check reads sentences.json and timing.js from a composition folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'r34-'));
  const put = (/** @type {string} */ f, /** @type {string} */ t) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t); };
  try {
    put('index.html', HTML);
    put('narration/sentences.json', JSON.stringify(SENTENCES));
    put('timing.js', 'window.OPN = { total: 30, beats: { s01: 0.4, s02: 9.5 } };\n');
    const ctx = { root: dir, post: { opening: OPENING }, art: { composition: dir }, rule: { params: { maxPromiseEndSec: 8 } } };
    assert.match(/** @type {any[]} */ (openingCheck.run(ctx))[0].msg, /later than 8s/);
    put('timing.js', 'window.OPN = { total: 30, beats: { s01: 0.4, s02: 5 } };\n');
    assert.deepEqual(openingCheck.run(ctx), []);
    assert.match(/** @type {any[]} */ (openingCheck.run({ ...ctx, post: {} }))[0].msg, /no opening/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const SERIES = { postTypes: ['teach'], linkPlacements: ['none'] };
const check = (/** @type {any[]} */ posts) => validatePosts(posts, SERIES, []);

test('validatePosts: an opening with a title and a promise of 20 words or fewer is accepted; a post without one is left to R34', () => {
  const twenty = Array.from({ length: 20 }, (_, i) => `w${i}`).join(' ');
  assert.deepEqual(check([{ slug: 'a', status: 'draft', animation: 'x', opening: { title: 'T', promise: twenty } }]), []);
  assert.deepEqual(check([{ slug: 'a', status: 'draft', animation: 'x' }]), []);
});

test('validatePosts: a malformed opening is named', () => {
  const bad = (/** @type {any} */ opening) => check([{ slug: 'a', status: 'draft', animation: 'x', opening }]);
  assert.match(bad('title')[0], /opening must be an object/);
  assert.ok(bad({ promise: 'P.' }).some(p => p.includes('opening.title')));
  assert.ok(bad({ title: 'T', promise: '  ' }).some(p => p.includes('opening.promise')));
  assert.ok(bad({ title: 'T', promise: 5 }).some(p => p.includes('opening.promise')));
  const twentyOne = Array.from({ length: 21 }, (_, i) => `w${i}`).join(' ');
  assert.ok(bad({ title: 'T', promise: twentyOne }).some(p => p.includes('over 20 words')));
});
