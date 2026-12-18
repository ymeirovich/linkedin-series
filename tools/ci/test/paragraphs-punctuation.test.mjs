// @ts-check
// Purpose: tests for R29 (the post's paragraphs stay short) and R30 (the punctuation forms his text uses).
// Usage: node --test tools/ci/test/
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countSentences, paragraphStats, paragraphProblems } from '../checks/teaser-paragraphs.mjs';
import { extractTeaserCopy } from '../lib.mjs';

const LIM = { maxSentences: 5, maxChars: 282 };

test('R29 counts sentences by . ! ? … and ignores a link line with no stop', () => {
  assert.equal(countSentences('One. Two! Three? Four… Five.'), 5);
  assert.equal(countSentences('Read how: [SUBSTACK LINK]'), 1);
  assert.equal(countSentences('He said "stop." Then left.'), 2);
  assert.equal(countSentences('Version 3.5 is out.'), 1);
});

test('R29 measures paragraphs by blank lines, in code points', () => {
  const s = paragraphStats('A b. C d.\n\n🙂🙂🙂\n \nlast one');
  assert.deepEqual(s.map(p => [p.sentences, p.chars]), [[2, 9], [1, 3], [1, 8]]);
});

test('R29 flags a paragraph over either limit and names its first words', () => {
  const six = 'Alpha beta. Two. Three. Four. Five. Six.';
  assert.match(paragraphProblems(`ok.\n\n${six}`, LIM)[0], /^paragraph starting "Alpha beta\. Two\. Three\. Four\.…" has 6 sentences \(limit 5\)$/);
  const wide = `Wide ${'x'.repeat(280)}.`;
  assert.match(paragraphProblems(wide, LIM)[0], /286 characters \(limit 282\)/);
  assert.deepEqual(paragraphProblems('Five. Four. Three. Two. One.\n\n' + 'y'.repeat(282), LIM), []);
});

test('R29 both published posts pass at the stored limits', () => {
  const lim = JSON.parse(readFileSync(new URL('../../../config/series.json', import.meta.url), 'utf8')).teaserParagraph;
  assert.deepEqual(lim, LIM);
  for (const wk of ['wk-01', 'wk-02']) {
    const copy = extractTeaserCopy(readFileSync(new URL(`../../../published/${wk}/linkedin-teaser.md`, import.meta.url), 'utf8'));
    assert.deepEqual(paragraphProblems(copy, lim), [], wk);
  }
});
