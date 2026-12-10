// @ts-check
// Purpose: unit tests for the rule schema fields (condition, action, owner, review_by, version, fixtures).
// Usage: node --test tools/ci/test/*.test.mjs
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIXTURE_TYPES, NEW_RULE_FIELDS, REQUIRED_RULE_FIELDS, pastReview, validateRules } from '../lib.mjs';

const root = mkdtempSync(join(tmpdir(), 'schema-'));
mkdirSync(join(root, 'checks'));
writeFileSync(join(root, 'checks', 'ok.mjs'), 'export default {}');
const checks = join(root, 'checks');
const good = () => ({
  id: 'R01', theme: 't', condition: 'c', action: 'a', tier: 'auto', type: 'script', level: 'HIGH', applies_to: ['teaser'],
  check: 'ok', sources: ['x'], owner: 'yitzchak', review_by: '2027-03-10', version: 1,
  fixtures: { pass: 'a.md', fail: 'b.md' },
});
const problems = (/** @type {any} */ r) => validateRules([r], root, checks);

test('a rule with every field has no problems', () => {
  assert.deepEqual(problems(good()), []);
  assert.deepEqual(problems({ ...good(), fixtures: { pass: 'a.md', fail: 'b.md' } }), []);
});

test('each new field missing gives its own problem line', () => {
  for (const f of NEW_RULE_FIELDS) {
    const r = /** @type {any} */ (good());
    delete r[f];
    const p = problems(r);
    assert.equal(p.length, 1, `${f}: ${p.join(' | ')}`);
    assert.match(p[0], new RegExp(`R01: .*${f}`));
  }
});

test('invalid review_by, version and fixtures are reported', () => {
  for (const bad of ['soon', '2027-13-40', '2027-3-1', 20270310]) {
    assert.ok(problems({ ...good(), review_by: bad }).some(p => p.includes('review_by')), String(bad));
  }
  for (const bad of [0, 1.5, '1', -2]) assert.ok(problems({ ...good(), version: bad }).some(p => p.includes('version')), String(bad));
  for (const bad of [{}, { pass: 'a' }, { pass: 'a', fail: '' }, { pass: 'a', fail: 'b', extra: 1 }, 'a.md', []]) {
    assert.ok(problems({ ...good(), fixtures: bad }).some(p => p.includes('fixtures')), JSON.stringify(bad));
  }
});

test('a past review_by is not a problem; it is listed for the report', () => {
  const old = { ...good(), review_by: '2020-01-01' };
  assert.deepEqual(problems(old), []);
  assert.deepEqual(pastReview([old, good()], '2026-12-10').map(r => r.id), ['R01']);
  assert.deepEqual(pastReview([good()], '2026-12-10'), []);
  assert.deepEqual(pastReview([{ ...good(), review_by: '2026-12-10' }], '2026-12-10'), []);
});

test('config/rule.schema.json and the validator require the same fields', () => {
  const schema = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../config/rule.schema.json'), 'utf8'));
  assert.deepEqual([...schema.required].sort(), [...REQUIRED_RULE_FIELDS].sort());
  for (const f of REQUIRED_RULE_FIELDS) assert.ok(schema.properties[f], `schema has no property ${f}`);
  // and the validator really demands each of them: dropping any one produces a problem
  for (const f of REQUIRED_RULE_FIELDS) {
    const r = /** @type {any} */ (good());
    delete r[f];
    assert.ok(problems(r).length > 0, `validator accepts a rule without ${f}`);
  }
});

test('a script and a render rule without fixtures each give one problem naming fixtures', () => {
  for (const type of ['script', 'render']) {
    const r = /** @type {any} */ ({ ...good(), type });
    delete r.fixtures;
    const p = problems(r);
    assert.equal(p.length, 1, `${type}: ${p.join(' | ')}`);
    assert.match(p[0], /R01: .*fixtures/);
  }
});

test('a judged and a card rule need no fixtures', () => {
  const judged = /** @type {any} */ ({ ...good(), type: 'judged', check: undefined, rubric: 'checks/ok.mjs' });
  const card = /** @type {any} */ ({ ...good(), type: 'card', tier: 'ask', check: undefined, card_template: 'checks/ok.mjs' });
  delete judged.fixtures;
  delete card.fixtures;
  for (const r of [judged, card]) {
    assert.ok(!validateRules([r], root, checks).some(p => p.includes('fixtures')), r.type);
  }
});

test('config/rule.schema.json requires fixtures for the same types as FIXTURE_TYPES', () => {
  const schema = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../config/rule.schema.json'), 'utf8'));
  assert.deepEqual(schema.allOf[0].if.properties.type.enum, FIXTURE_TYPES);
  assert.deepEqual(schema.allOf[0].then.required, ['fixtures']);
});
