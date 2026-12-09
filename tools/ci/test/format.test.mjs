// @ts-check
// Purpose: unit tests for post formats: the LinkedIn-only check (R26) and rule validation of `formats`.
// Usage: node --test tools/ci/test/*.test.mjs
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { linkedinOnlyProblems } from '../checks/linkedin-only-post.mjs';
import { formatOf, validateRules } from '../lib.mjs';

const POST = (body, comment) => `# T\n\n**Post copy:**\n\n${body}\n\n---\n\n**First comment:**\n\n${comment}\n`;

test('a LinkedIn-only post under the limit with linked sources passes', () => {
  assert.deepEqual(linkedinOnlyProblems(POST('A short post.', '1. Source https://example.org/a'), 3000), []);
});

test('over the character limit, or sources without links, are reported', () => {
  const long = 'x'.repeat(3001);
  assert.equal(linkedinOnlyProblems(POST(long, 'https://example.org'), 3000).length, 1);
  assert.match(linkedinOnlyProblems(POST('ok', '1. A book, no link'), 3000)[0], /no source links/);
  assert.match(linkedinOnlyProblems('# T\n\n**Post copy:**\n\nok\n', 3000)[0], /no "First comment"/);
});

test('posts default to the article format', () => {
  assert.equal(formatOf(/** @type {any} */ ({ slug: 'a' })), 'article');
  assert.equal(formatOf(/** @type {any} */ ({ slug: 'a', format: 'linkedin-only' })), 'linkedin-only');
});

test('validateRules rejects an unknown format', () => {
  const root = mkdtempSync(join(tmpdir(), 'fmt-'));
  mkdirSync(join(root, 'checks'));
  writeFileSync(join(root, 'checks', 'ok.mjs'), 'export default {}');
  const rule = { id: 'R01', theme: 't', tier: 'auto', type: 'script', level: 'HIGH', applies_to: ['teaser'], check: 'ok', sources: ['x'], formats: ['tiktok'] };
  assert.ok(validateRules(/** @type {any} */ ([rule]), root, join(root, 'checks')).some(p => p.includes('formats')));
});
