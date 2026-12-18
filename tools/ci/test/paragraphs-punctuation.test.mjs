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

import { punctuationProblems } from '../checks/punctuation.mjs';

test('R30 leaves the em dash, straight apostrophes and number ranges alone', () => {
  assert.deepEqual(punctuationProblems("It isn't — quite — ready; 90–140 words, 2026-12-18.\n- a list item\n  - nested"), []);
});

test('R30 flags an en dash and a spaced hyphen used as a dash, with the line', () => {
  const found = punctuationProblems('fine\nA – B\nC - D\nok — fine\n9 – x');
  assert.deepEqual(found.map(f => f.line), [2, 3, 5]);
  assert.match(found[0].msg, /^line 2: en dash "–" used as a dash/);
  assert.match(found[1].msg, /^line 3: spaced hyphen " - " used as a dash/);
});

test('R30 flags a line that mixes straight and curly apostrophes, not two lines that each keep one', () => {
  assert.deepEqual(punctuationProblems("it's here\nit’s there"), []);
  const found = punctuationProblems("it's and it’s\nok");
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /^line 1: mixes straight "'" and curly "’" apostrophes$/);
});

test('R30 ignores code and a teaser title or attach line when told to', () => {
  assert.deepEqual(punctuationProblems('use `a - b` and `x – y`\n```\nc - d\n```\n'), []);
  assert.deepEqual(punctuationProblems('# Week 1 - teaser\n**Attach:** `a – b`\nbody', { skip: /^#\s|^\*\*Attach/ }), []);
});
