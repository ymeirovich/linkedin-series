// @ts-check
// Purpose: tests for tools/slop-lint.mjs — word lists read from config, and protected spans (quotes, code, links, names).
// Usage: node --test tools/ci/test/
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../slop-lint.mjs', import.meta.url));
const DIR = mkdtempSync(join(tmpdir(), 'slop-'));
let n = 0;
/** Lint `text` as a file; return the lines that carry a finding. @param {string} text */
function lint(text, lexicon = '') {
  const f = join(DIR, `post-${n++}.md`);
  writeFileSync(f, text);
  const env = lexicon ? { ...process.env, SLOP_LEXICON: lexicon } : process.env;
  const r = spawnSync(process.execPath, [SCRIPT, f], { encoding: 'utf8', env });
  return r.stdout.split('\n').filter(l => /^\s*\[(HIGH|MED|LOW)\]/.test(l));
}
const phrase = (/** @type {string[]} */ ls) => ls.filter(l => /banned-phrase|pack-/.test(l));

test('a banned phrase in his own prose is still flagged, with its line number', () => {
  const ls = phrase(lint('First line.\n\nWe will delve into it.\n'));
  assert.equal(ls.length, 1);
  assert.match(ls[0], /banned-phrase:3 — "delve"/);
});

test('2026-12-15 cases: "test harness" is neither flagged nor changed, a quoted sentence is left alone, an em dash raises nothing', () => {
  assert.deepEqual(phrase(lint('I rebuilt the test harness before lunch.\n')), []);
  assert.deepEqual(phrase(lint('He wrote: "We delve into the tapestry of seamless synergy." I disagreed.\n')), []);
  const filler = 'The render ran on the second machine and took nine minutes each time. '.repeat(12);
  assert.deepEqual(lint(`${filler}The build passed \u2014 then the render failed, twice.\n`).filter(l => /banned|pack-|em-dash/.test(l)), []);
});

test('quotes (straight and curly), inline code and links are skipped; the line number of a later hit holds', () => {
  const text = 'She said \u201Cwe will delve\u201D and `leverage the power` and https://x.example/delve-into.\n\nThen we delve.\n';
  const ls = phrase(lint(text));
  assert.equal(ls.length, 1);
  assert.match(ls[0], /banned-phrase:3 — "delve"/);
});

test('a quote that is never closed protects nothing, and never hides the next paragraph', () => {
  const ls = phrase(lint('He said "we delve.\n\nWe delve again.\n'));
  assert.equal(ls.length, 2);
  assert.match(ls[0], /:1 /);
  assert.match(ls[1], /:3 /);
});

test('names listed under protected_names are skipped; the same words elsewhere are still flagged', () => {
  const lex = join(DIR, 'lex.yaml');
  writeFileSync(lex, 'banned: [empower]\nabstract: []\nfailure_markers: []\nprotected_names: [Empower Academy]\n');
  assert.deepEqual(phrase(lint('I teach at Empower Academy on Tuesdays.\n', lex)), []);
  assert.equal(phrase(lint('We empower people.\n', lex)).length, 1);
});

test('the pack\'s words and tells are LOW, name their line, and are never a banned-phrase HIGH', () => {
  const ls = lint('Plain opener.\n\nWe leverage it. It\u2019s not just a tool, it\u2019s a plan \uD83D\uDE80\n');
  const pack = ls.filter(l => /pack-/.test(l));
  assert.equal(pack.length, 3);
  assert.ok(pack.every(l => l.startsWith('  [LOW]')));
  assert.match(pack[0], /pack-word:3 — "leverage" .* Try: use/);
  assert.ok(pack.some(l => /pack-structure:3/.test(l)));
  assert.ok(!ls.some(l => /banned-phrase/.test(l)));
});

test('a pack entry\'s exceptions clear a hit that overlaps them, and only that hit', () => {
  assert.deepEqual(lint('The test harness is green.\n').filter(l => /pack-/.test(l)), []);
  assert.deepEqual(lint('Unlock the account first.\n').filter(l => /pack-/.test(l)), []);
  assert.equal(lint('We harness the data. The test harness is green.\n').filter(l => /pack-/.test(l)).length, 1);
  assert.equal(lint('Unlock your potential.\n').filter(l => /pack-/.test(l)).length, 1);
});

test('the pack\'s entries do not fire on the published posts', () => {
  for (const wk of ['wk-01', 'wk-02']) for (const f of ['linkedin-teaser.md', 'substack-post.md']) {
    const r = spawnSync(process.execPath, [SCRIPT, fileURLToPath(new URL(`../../../published/${wk}/${f}`, import.meta.url))], { encoding: 'utf8' });
    assert.doesNotMatch(r.stdout, /pack-(word|structure)/, `${wk}/${f}`);
  }
});

test('pack words inside quotes, code and links are not flagged', () => {
  assert.deepEqual(lint('He called it "robust and pivotal", `leverage()`, https://x.example/leverage.\n').filter(l => /pack-/.test(l)), []);
});
