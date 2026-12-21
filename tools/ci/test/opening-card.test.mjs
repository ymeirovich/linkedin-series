// @ts-check
// Purpose: tests for R34 v2 (every video opens on the problem and promise and closes on the recap) and for the `opening` and `closing` post fields.
// Usage: node --test tools/ci/test/*.test.mjs
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { openingProblems, openingEnd } from '../checks/opening-card.mjs';
import openingCheck from '../checks/opening-card.mjs';
import { validatePosts } from '../lib.mjs';

const OPENING = { title: 'Budgets that hold', problem: 'My AI runs keep overspending.', promise: 'Here is how I stopped it.' };
const CLOSING = { recap: 'Guessed budgets overspent; budgets computed from steps held.' };
const HTML = '<script src="shared/post.js"></script><script>SeriesCards.opening(stage, master, 0, 5); SeriesCards.closing(stage, master, 24, 27)</script>';
const SENTENCES = { timingGlobal: 'OPN', sentences: [
  { id: 's01', scene: 'opening', text: OPENING.problem }, { id: 's02', scene: 'opening', text: OPENING.promise },
  { id: 's03', scene: 'scene1', text: 'Next.' }, { id: 's04', scene: 'closing', text: CLOSING.recap },
] };
const TIMING = { total: 30, beats: { s01: 0.4, s02: 3, s03: 5.2, s04: 24 }, scenes: { opening: { start: 0, end: 5.2 } } };
const ok = { opening: OPENING, closing: CLOSING, indexHtml: HTML, sentences: SENTENCES, timing: TIMING, maxOpeningEndSec: 10 };
/** @param {any[]} list @returns {any} */
const withSentences = list => ({ ...SENTENCES, sentences: list });

test('R34: a video that opens and closes as required has no problems', () => {
  assert.deepEqual(openingProblems(ok), []);
});

test('R34: no opening problem or promise is named and stops there; the title is not required', () => {
  for (const o of [undefined, {}, { title: 'T', promise: 'P.' }, { problem: 'Q?' }, { problem: ' ', promise: 'P.' }]) {
    const p = openingProblems({ ...ok, opening: o });
    assert.equal(p.length, 1);
    assert.match(p[0], /no opening \{problem, promise\}/);
  }
  assert.deepEqual(openingProblems({ ...ok, opening: { problem: OPENING.problem, promise: OPENING.promise } }), []);
});

test('R34: no closing recap is a problem of its own', () => {
  for (const c of [undefined, {}, { recap: '  ' }]) {
    const p = openingProblems({ ...ok, closing: c });
    assert.equal(p.length, 1);
    assert.match(p[0], /no closing \{recap\}/);
  }
  assert.equal(openingProblems({ ...ok, opening: undefined, closing: undefined }).length, 2);
});

test('R34: index.html must load shared/post.js and call SeriesCards.opening and SeriesCards.closing', () => {
  const call = 'SeriesCards.opening(s,m,0,5); SeriesCards.closing(s,m,9,12)';
  assert.deepEqual(openingProblems({ ...ok, indexHtml: `<script>${call}</script>` }), ['index.html does not load shared/post.js']);
  assert.deepEqual(openingProblems({ ...ok, indexHtml: '<script src="shared/post.js"></script><script>SeriesCards.closing(s,m,9,12)</script>' }), ['index.html never calls SeriesCards.opening']);
  assert.deepEqual(openingProblems({ ...ok, indexHtml: '<script src="shared/post.js"></script><script>SeriesCards.opening(s,m,0,5)</script>' }), ['index.html never calls SeriesCards.closing']);
});

test('R34: the first two narrated sentences must be the problem, then the promise (whitespace aside)', () => {
  const [a, b, c, d] = SENTENCES.sentences;
  assert.deepEqual(openingProblems({ ...ok, sentences: withSentences([{ ...a, text: `  ${OPENING.problem} ` }, b, c, d]) }), []);
  const first = openingProblems({ ...ok, sentences: withSentences([{ ...a, text: 'Something else.' }, b, c, d]) });
  assert.equal(first.length, 1); assert.match(first[0], /first narrated sentence is not the problem/);
  const second = openingProblems({ ...ok, sentences: withSentences([a, { ...b, text: 'Something else.' }, c, d]) });
  assert.equal(second.length, 1); assert.match(second[0], /second narrated sentence is not the promise/);
  const swapped = openingProblems({ ...ok, sentences: withSentences([b, a, c, d]) });
  assert.equal(swapped.length, 2);
});

test('R34: the last narrated sentence must be the recap', () => {
  const [a, b, c, d] = SENTENCES.sentences;
  const p = openingProblems({ ...ok, sentences: withSentences([a, b, c, { ...d, text: 'Not the recap.' }]) });
  assert.equal(p.length, 1); assert.match(p[0], /last narrated sentence is not the recap/);
});

test('R34: missing or short sentences.json is one problem', () => {
  assert.match(openingProblems({ ...ok, sentences: null })[0], /no narration\/sentences\.json/);
  assert.match(openingProblems({ ...ok, sentences: { sentences: SENTENCES.sentences.slice(0, 2) } })[0], /no narration\/sentences\.json/);
});

test('R34: the promise must end by params.maxOpeningEndSec in the timing', () => {
  assert.deepEqual(openingProblems({ ...ok, timing: { ...TIMING, beats: { ...TIMING.beats, s03: 10 } } }), []);
  const p = openingProblems({ ...ok, timing: { ...TIMING, beats: { ...TIMING.beats, s03: 10.1 } } });
  assert.match(p[0], /ends at 10\.1s, later than 10s/);
  assert.match(openingProblems({ ...ok, timing: null })[0], /does not say when/);
});

test('R34: openingEnd uses the third sentence, else the promise scene end, else the total', () => {
  assert.equal(openingEnd(SENTENCES, TIMING), 5.2);
  const two = { sentences: SENTENCES.sentences.slice(0, 2) };
  assert.equal(openingEnd(two, TIMING), 5.2);
  assert.equal(openingEnd(two, { total: 30, beats: {} }), 30);
  assert.equal(openingEnd(two, { beats: {} }), null);
  assert.equal(openingEnd({ sentences: SENTENCES.sentences.slice(0, 1) }, TIMING), null);
});

test('R34: the check reads sentences.json and timing.js from a composition folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'r34-'));
  const put = (/** @type {string} */ f, /** @type {string} */ t) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t); };
  try {
    put('index.html', HTML);
    put('narration/sentences.json', JSON.stringify(SENTENCES));
    put('timing.js', 'window.OPN = { total: 30, beats: { s01: 0.4, s02: 3, s03: 11.5, s04: 24 } };\n');
    const ctx = { root: dir, post: { opening: OPENING, closing: CLOSING }, art: { composition: dir }, rule: { params: { maxOpeningEndSec: 10 } } };
    assert.match(/** @type {any[]} */ (openingCheck.run(ctx))[0].msg, /later than 10s/);
    put('timing.js', 'window.OPN = { total: 30, beats: { s01: 0.4, s02: 3, s03: 5, s04: 24 } };\n');
    assert.deepEqual(openingCheck.run(ctx), []);
    assert.match(/** @type {any[]} */ (openingCheck.run({ ...ctx, post: {} }))[0].msg, /no opening/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const SERIES = { postTypes: ['teach'], linkPlacements: ['none'] };
const check = (/** @type {any[]} */ posts) => validatePosts(posts, SERIES, []);
const words = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');

test('validatePosts: opening and closing within the word limits are accepted; absent fields are left to R34', () => {
  assert.deepEqual(check([{ slug: 'a', status: 'draft', animation: 'x', opening: { title: 'T', problem: words(12), promise: words(20) }, closing: { recap: words(30) } }]), []);
  assert.deepEqual(check([{ slug: 'a', status: 'draft', animation: 'x' }]), []);
  assert.deepEqual(check([{ slug: 'a', status: 'draft', animation: 'x', opening: { title: 'T', promise: 'P.' } }]), []);
});

test('validatePosts: a malformed opening or closing is named', () => {
  const bad = (/** @type {any} */ opening, /** @type {any} */ closing) => check([{ slug: 'a', status: 'draft', animation: 'x', opening, closing }]);
  assert.match(bad('title')[0], /opening must be an object/);
  assert.ok(bad({ problem: 5, promise: 'P.' }).some(p => p.includes('opening.problem')));
  assert.ok(bad({ problem: 'Q?', promise: '  ' }).some(p => p.includes('opening.promise')));
  assert.ok(bad({ title: '', problem: 'Q?', promise: 'P.' }).some(p => p.includes('opening.title')));
  assert.ok(bad({ problem: words(13), promise: 'P.' }).some(p => p.includes('opening.problem is over 12 words')));
  assert.ok(bad({ problem: 'Q?', promise: words(21) }).some(p => p.includes('opening.promise is over 20 words')));
  assert.match(bad(undefined, 'recap')[0], /closing must be an object/);
  assert.ok(bad(undefined, { recap: 7 }).some(p => p.includes('closing.recap must be')));
  assert.ok(bad(undefined, { recap: words(31) }).some(p => p.includes('closing.recap is over 30 words')));
});
