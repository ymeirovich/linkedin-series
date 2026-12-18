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
