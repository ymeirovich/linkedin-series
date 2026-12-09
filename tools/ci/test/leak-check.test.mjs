// @ts-check
// Purpose: unit tests for the public-repo leak check and the redaction pattern loader.
// Usage: node --test tools/ci/test/*.test.mjs
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanFiles } from '../leak-check.mjs';
import { loadRedactionPatterns } from '../lib.mjs';

const PATTERNS = [{ label: 'colleague name', regex: '\\bdana\\b', flags: 'i' }];

test('scanFiles reports file, line and label, and skips binary files', () => {
  const files = { 'a.md': Buffer.from('fine\nmet Dana today'), 'b.png': Buffer.from([0, 1, 2, 100, 97, 110, 97]), 'c.md': Buffer.from('clean') };
  const hits = scanFiles(Object.keys(files), PATTERNS, f => files[/** @type {keyof typeof files} */ (f)]);
  assert.deepEqual(hits, [{ file: 'a.md', line: 2, label: 'colleague name' }]);
});

test('loadRedactionPatterns prefers the environment, then private/redaction.json, else null', () => {
  const root = mkdtempSync(join(tmpdir(), 'red-'));
  const saved = process.env.REDACTION_PATTERNS_JSON;
  delete process.env.REDACTION_PATTERNS_JSON;
  assert.equal(loadRedactionPatterns(root), null);
  mkdirSync(join(root, 'private'));
  writeFileSync(join(root, 'private', 'redaction.json'), JSON.stringify({ patterns: PATTERNS }));
  assert.equal(loadRedactionPatterns(root)?.length, 1);
  process.env.REDACTION_PATTERNS_JSON = JSON.stringify({ patterns: [...PATTERNS, ...PATTERNS] });
  assert.equal(loadRedactionPatterns(root)?.length, 2);
  if (saved === undefined) delete process.env.REDACTION_PATTERNS_JSON; else process.env.REDACTION_PATTERNS_JSON = saved;
});
