// @ts-check
// Purpose: tests for R27 (invisible characters and its --fix) and R28 (the post's first line).
// Usage: node --test tools/ci/test/
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findInvisible, fixInvisible } from '../checks/invisible-chars.mjs';
import { line1Problems } from '../checks/teaser-line1.mjs';

const SCRIPT = fileURLToPath(new URL('../checks/invisible-chars.mjs', import.meta.url));
// one of each class: zero-width space, word joiner, BOM, bidi mark, soft hyphen, tag character, NBSP, narrow NBSP
const DIRTY = '\uFEFFa\u200Bb\u2060c\u200Ed\u00ADe\u{E0041}f\u00A0g\u202Fh\r\nsecond line — “quoted” é 🙂\n';
const CLEAN = 'abcdef g h\r\nsecond line — “quoted” é 🙂\n';

test('R27 names every invisible class by code point and line', () => {
  const found = findInvisible(DIRTY);
  assert.deepEqual(found.map(f => f.cp), ['U+FEFF', 'U+200B', 'U+2060', 'U+200E', 'U+00AD', 'U+E0041', 'U+00A0', 'U+202F']);
  assert.ok(found.every(f => f.line === 1));
  assert.equal(findInvisible('ok\nbad\u200B').at(0)?.line, 2);
});

test('R27 --fix changes only the invisible characters, and a second run finds nothing', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'inv-')), 'post.md');
  writeFileSync(f, DIRTY);
  const r = spawnSync(process.execPath, [SCRIPT, '--fix', f], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /removed 8/);
  assert.equal(readFileSync(f, 'utf8'), CLEAN);
  assert.deepEqual(findInvisible(readFileSync(f, 'utf8')), []);
  const again = spawnSync(process.execPath, [SCRIPT, '--fix', f], { encoding: 'utf8' });
  assert.match(again.stdout, /removed 0/);
  assert.equal(readFileSync(f, 'utf8'), CLEAN);
  assert.equal(fixInvisible(CLEAN).count, 0);
});

test('R27 leaves emoji, accents and dashes alone', () => {
  assert.deepEqual(findInvisible('café — 🙂 “x” …'), []);
});

test('R27 keeps emoji joined by a zero-width joiner, in the check and in --fix', () => {
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'; // 👨‍👩‍👧
  const profession = '\u{1F469}\u{1F3FD}\u200D\u{1F4BB}'; // 👩🏽‍💻 with a skin tone
  const withVs = '\u2764\uFE0F\u200D\u{1F525}'; // ❤️‍🔥 with a variation selector
  const text = `family ${family}, profession ${profession}, heart ${withVs}.\n`;
  assert.deepEqual(findInvisible(text), []);
  assert.deepEqual(fixInvisible(text), { fixed: text, count: 0 });
  const f = join(mkdtempSync(join(tmpdir(), 'inv-')), 'post.md');
  writeFileSync(f, text);
  const r = spawnSync(process.execPath, [SCRIPT, '--fix', f], { encoding: 'utf8' });
  assert.match(r.stdout, /removed 0/);
  assert.equal(readFileSync(f, 'utf8'), text);
});

test('R27 still flags and removes a joiner between letters, or next to an emoji on one side only', () => {
  assert.deepEqual(findInvisible('a\u200Db').map(f => f.cp), ['U+200D']);
  assert.equal(fixInvisible('a\u200Db').fixed, 'ab');
  const half = '\u{1F469}\u200Dx and y\u200D\u{1F4BB}';
  assert.equal(findInvisible(half).length, 2);
  assert.equal(fixInvisible(`\u{1F468}\u200D\u{1F469} a\u200Db`).fixed, '\u{1F468}\u200D\u{1F469} ab');
});

test('R28 counts an emoji and an accented letter as one character each', () => {
  assert.deepEqual(line1Problems('é'.repeat(139) + '1', 140), []);
  assert.deepEqual(line1Problems('🙂'.repeat(139) + '1', 140), []);
  assert.match(line1Problems('🙂'.repeat(140) + '1', 140)[0], /first line is 141 characters \(limit 140\)/);
});

test('R28 flags a first line with no number, and reads the first non-empty line only', () => {
  assert.deepEqual(line1Problems('\n\nNo digits here.\n\nBut 12 here.', 140), ['first line has no number']);
  assert.deepEqual(line1Problems('We found 3 things.\n\nlater', 140), []);
  assert.deepEqual(line1Problems('', 140), []);
});
