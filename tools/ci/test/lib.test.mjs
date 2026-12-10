// @ts-check
// Purpose: unit tests for tools/ci/lib.mjs (prose parsing, numbers, rule validation, composition hash).
// Usage: node --test tools/ci/test/
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  articleBody, compositionHash, extractNumbers, extractTeaserCopy, numberInEvidence, validateRules, wordCount,
} from '../lib.mjs';

test('extractTeaserCopy takes the lines between "**Post copy" and the first ---', () => {
  const md = '# Week 5\n\n**Post copy:**\n\nFirst line.\n\nLast line [SUBSTACK LINK]\n\n---\n\n**Attach:** x.mp4\n';
  assert.equal(extractTeaserCopy(md), 'First line.\n\nLast line [SUBSTACK LINK]');
});

test('extractTeaserCopy falls back to the text after the first heading', () => {
  assert.equal(extractTeaserCopy('# Title\nBody here\n---\nnotes'), 'Body here');
});

test('articleBody drops headings; wordCount counts words with letters or digits', () => {
  const body = articleBody('# Title\n\nOne two three.\n\n## Section\n\nFour — five.');
  assert.equal(wordCount(body), 5);
});

test('extractNumbers keeps facts, skips small counts, code spans, URLs and file names', () => {
  const text = 'Four scenes. 48 topics and 6,898 sheets cost 8.0M. Ratio 5.43x, 2 steps. `v12_report.md` https://a.b/123 x_99.mp4';
  assert.deepEqual(extractNumbers(text).map(n => n.value), ['48', '6898', '8.0', '5.43']);
});

test('extractNumbers skips structural labels such as "Topic 3.4" and "Module 12"', () => {
  assert.deepEqual(extractNumbers('Topic 3.4 and Module 12 cost 35 reads').map(n => n.value), ['35']);
});

test('numberInEvidence matches thousands separators and refuses partial digits', () => {
  assert.equal(numberInEvidence('6898', 'we found 6,898 contact sheets'), true);
  assert.equal(numberInEvidence('5.43', 'a 5.43x reduction'), true);
  assert.equal(numberInEvidence('43', 'a 5.43x reduction'), false);
  assert.equal(numberInEvidence('48', '148 topics'), false);
});

test('validateRules reports a rule without a home and accepts a complete one', () => {
  const root = mkdtempSync(join(tmpdir(), 'rules-'));
  mkdirSync(join(root, 'checks'));
  writeFileSync(join(root, 'checks', 'ok.mjs'), 'export default {}');
  const good = { id: 'R01', theme: 't', tier: 'auto', type: 'script', level: 'HIGH', applies_to: ['teaser'], check: 'ok', sources: ['x'],
    condition: 'c', action: 'a', owner: 'yitzchak', review_by: '2027-03-10', version: 1, fixtures: { pass: 'p', fail: 'f' } };
  const noHome = { ...good, id: 'R02', check: 'missing' };
  const badCard = { ...good, id: 'R03', type: 'card', tier: 'auto', check: undefined };
  const problems = validateRules(/** @type {any} */ ([good, noHome, badCard]), root, join(root, 'checks'));
  assert.ok(problems.some(p => p.startsWith('R02') && p.includes('not found')));
  assert.ok(problems.some(p => p.startsWith('R03') && p.includes('tier ask')));
  assert.ok(!problems.some(p => p.startsWith('R01')));
});

test('compositionHash changes when a scene changes and ignores vendor and renders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'comp-'));
  mkdirSync(join(dir, 'scenes')); mkdirSync(join(dir, 'vendor')); mkdirSync(join(dir, 'renders'));
  writeFileSync(join(dir, 'index.html'), '<div id="caption"></div>');
  writeFileSync(join(dir, 'scenes', 'scene1.js'), 'a');
  const h1 = compositionHash(dir);
  writeFileSync(join(dir, 'vendor', 'gsap.min.js'), 'lib');
  writeFileSync(join(dir, 'renders', 'meta.json'), '{}');
  assert.equal(compositionHash(dir), h1);
  writeFileSync(join(dir, 'scenes', 'scene1.js'), 'b');
  assert.notEqual(compositionHash(dir), h1);
});
