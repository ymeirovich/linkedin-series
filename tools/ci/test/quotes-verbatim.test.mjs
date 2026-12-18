// @ts-check
// Purpose: tests for R31 (quotes appear word for word in the evidence).
// Usage: node --test tools/ci/test/quotes-verbatim.test.mjs
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import quotes, { normalise, quotedSpans } from '../checks/quotes-verbatim.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'ql-'));
const teaserMd = (/** @type {string} */ copy) => `# T\n\n**Post copy:**\n\n${copy}\n\n---\n`;

/** @param {string} copy @param {string|null} evidence null: private evidence that is not in the checkout */
function runQuotes(copy, evidence) {
  const root = tmp();
  mkdirSync(join(root, 'private/evidence'), { recursive: true });
  writeFileSync(join(root, 'teaser.md'), teaserMd(copy));
  const ev = join(root, 'private/evidence/e.md');
  if (evidence !== null) writeFileSync(ev, evidence);
  return quotes.run({ root, art: { teaser: join(root, 'teaser.md'), evidence: [ev] }, rule: { applies_to: ['teaser', 'article'] } });
}

test('R31: a quote found in the evidence passes, also across whitespace and quote-mark differences', () => {
  assert.deepEqual(runQuotes('He said "we never read the release notes".', 'x\n"we never   read the\nrelease notes"\n'), []);
  assert.deepEqual(runQuotes('He said \u201Cit wasn\u2019t worth the time\u201D to me.', 'He said "it wasn\'t worth the time" twice.'), []);
});

test('R31: one changed word fails, with the line and the quote', () => {
  const f = runQuotes('Intro.\n\nHe said "we never read the release notes".', 'we never open the release notes');
  assert.equal(f.length, 1);
  assert.equal(f[0].line, 7);
  assert.match(f[0].msg, /we never read the release notes/);
});

test('R31: case and punctuation count', () => {
  assert.equal(runQuotes('He said "We never read the notes".', 'we never read the notes').length, 1);
  assert.equal(runQuotes('He said "we never read the notes".', 'we never read the notes.').length, 0); // evidence may run on past the quote
  assert.equal(runQuotes('He said "we never, ever read the notes".', 'we never ever read the notes').length, 1);
});

test('R31: a quote of 3 words or fewer is ignored, 4 words is checked; quotes inside code are ignored', () => {
  assert.deepEqual(runQuotes('The "ready for review" label and `"not in the evidence at all"` stay.', 'nothing relevant'), []);
  assert.equal(runQuotes('The "ready for the review" label.', 'nothing relevant').length, 1);
  assert.deepEqual(quotedSpans('a "one two three" b \u201Cone two three four\u201D c'), ['one two three four']);
  assert.equal(normalise(' \u201Ca\u201D \n b\u2019s '), '"a" b\'s');
});

test('R31: private evidence that is absent gives one LOW and nothing else', () => {
  const f = runQuotes('He said "we never read the release notes".', null);
  assert.equal(f.length, 1);
  assert.equal(f[0].level, 'LOW');
});
