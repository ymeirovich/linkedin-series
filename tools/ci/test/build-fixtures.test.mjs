// @ts-check
// Purpose: unit tests for tools/ci/build-fixtures.mjs: the build is deterministic, the committed fixtures equal what
//          it writes (drift check), every rule with fixtures has a spec, and every fail spec says what it expects.
// Usage: node --test tools/ci/test/
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPECS, buildFixtures, committedFiles } from '../build-fixtures.mjs';
import { loadRules } from '../lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const committed = join(root, 'tools/ci/fixtures');
const tmp = () => mkdtempSync(join(tmpdir(), 'build-fixtures-'));
/** Ids whose fixtures are committed, so the drift check also passes before they exist. */
const built = Object.keys(SPECS).filter(id => existsSync(join(committed, id)));

test('building twice gives identical bytes', () => {
  const a = tmp(), b = tmp();
  const fa = buildFixtures(a), fb = buildFixtures(b);
  assert.deepEqual(fa, fb);
  for (const f of fa) assert.equal(readFileSync(join(a, f), 'utf8'), readFileSync(join(b, f), 'utf8'), f);
});

test('the committed fixtures equal what the builder writes, with no extra file', () => {
  const out = tmp();
  const files = buildFixtures(out, built);
  assert.deepEqual(committedFiles(committed, built), [...files].sort(), 'file lists differ: run npm run fixtures');
  for (const f of files) assert.equal(readFileSync(join(committed, f), 'utf8'), readFileSync(join(out, f), 'utf8'), `${f} differs: run npm run fixtures`);
});

test('every rule that carries fixtures has a spec and points at tools/ci/fixtures/<id>/pass|fail', () => {
  for (const rule of loadRules(root).filter(r => r.fixtures)) {
    assert.ok(SPECS[rule.id], `${rule.id} has fixtures in rules.yaml but no entry in SPECS`);
    assert.equal(rule.fixtures?.pass, `tools/ci/fixtures/${rule.id}/pass`);
    assert.equal(rule.fixtures?.fail, `tools/ci/fixtures/${rule.id}/fail`);
  }
});

test('every fail spec has a fixture.json with a non-empty expect', () => {
  for (const [id, spec] of Object.entries(SPECS)) {
    const cfg = /** @type {any} */ (spec.fail['fixture.json']);
    assert.ok(cfg && typeof cfg.expect === 'string' && cfg.expect.trim(), `${id} fail has no expect`);
  }
});
