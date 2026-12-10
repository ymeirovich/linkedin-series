// @ts-check
// Purpose: unit tests for tools/ci/fixtures.mjs (the rule fixture runner), with synthetic checks in a temp root.
// Usage: node --test tools/ci/test/
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkFixtures, fixturePost } from '../fixtures.mjs';

const ENV = 'SER_FIXTURE_FLAG';

const root = mkdtempSync(join(tmpdir(), 'fixtures-'));
const checks = join(root, 'checks');
mkdirSync(checks);
writeFileSync(join(checks, 'flag.mjs'), `
import { readFileSync } from 'node:fs';
export default { run(ctx) {
  const level = ctx.rule.params && ctx.rule.params.findingLevel;
  return readFileSync(ctx.art.teaser, 'utf8').split('\\n').filter(l => l.includes('BAD')).map(l => ({ level, msg: 'found BAD' }));
} };`);
writeFileSync(join(checks, 'envflag.mjs'), `
export default { run() { const v = process.env.${ENV}; return v ? [{ msg: 'flag=' + v }] : []; } };`);

/** @param {string} name @param {string} teaser @param {any} [cfg] */
function fixture(name, teaser, cfg) {
  const d = join(root, 'fx', name);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'linkedin-teaser.md'), teaser);
  if (cfg) writeFileSync(join(d, 'fixture.json'), JSON.stringify(cfg));
  return `fx/${name}`;
}
const CLEAN = '# t\n\nall fine\n';
const DIRTY = '# t\n\nthis is BAD\n';

/** @param {any} over */
const rule = (over = {}) => ({ id: 'R90', type: 'script', level: 'HIGH', applies_to: ['teaser'], check: 'flag', ...over });
const run = (/** @type {any[]} */ rules) => checkFixtures(rules, root, checks, {});

test('(a) a clean pass and a matching fail give no problems', async () => {
  const r = rule({ fixtures: { pass: fixture('a-pass', CLEAN), fail: fixture('a-fail', DIRTY, { expect: 'found BAD' }) } });
  const res = await run([r]);
  assert.deepEqual(res.problems, []);
  assert.equal(res.covered, 1);
  assert.equal(res.total, 1);
});

test('(b) a pass fixture that fires is a problem', async () => {
  const r = rule({ fixtures: { pass: fixture('b-pass', DIRTY), fail: fixture('b-fail', DIRTY, { expect: 'BAD' }) } });
  const res = await run([r]);
  assert.equal(res.problems.length, 1);
  assert.match(res.problems[0], /^R90 pass fixture: check fired/);
});

test('(c) a fail fixture that finds nothing is a problem', async () => {
  const r = rule({ fixtures: { pass: fixture('c-pass', CLEAN), fail: fixture('c-fail', CLEAN, { expect: 'BAD' }) } });
  const res = await run([r]);
  assert.equal(res.problems.length, 1);
  assert.match(res.problems[0], /^R90 fail fixture: check found nothing/);
});

test('(d) a fail finding whose msg lacks expect is a problem', async () => {
  const r = rule({ fixtures: { pass: fixture('d-pass', CLEAN), fail: fixture('d-fail', DIRTY, { expect: 'something else' }) } });
  const res = await run([r]);
  assert.equal(res.problems.length, 1);
  assert.match(res.problems[0], /^R90 fail fixture: no HIGH finding contains "something else"/);
});

test('(e) a fail fixture without expect is a problem', async () => {
  const r = rule({ fixtures: { pass: fixture('e-pass', CLEAN), fail: fixture('e-fail', DIRTY) } });
  const res = await run([r]);
  assert.equal(res.problems.length, 1);
  assert.match(res.problems[0], /^R90 fail fixture: .*"expect"/);
});

test('(f) a finding at a lower level than the rule does not count as a fail', async () => {
  const r = rule({ params: { findingLevel: 'MED' }, fixtures: { pass: fixture('f-pass', CLEAN), fail: fixture('f-fail', DIRTY, { expect: 'BAD' }) } });
  const res = await run([r]);
  assert.equal(res.problems.length, 1);
  assert.match(res.problems[0], /^R90 fail fixture: no finding at level HIGH/);
});

test('(g) a missing fixture directory is a problem', async () => {
  const r = rule({ fixtures: { pass: fixture('g-pass', CLEAN), fail: 'fx/g-missing' } });
  const res = await run([r]);
  assert.equal(res.problems.length, 1);
  assert.match(res.problems[0], /^R90 fail fixture: directory not found/);
});

test('(h) a fixture with none of the rule kinds is a problem', async () => {
  const r = rule({ applies_to: ['article'], fixtures: { pass: fixture('h-pass', CLEAN), fail: fixture('h-fail', DIRTY, { expect: 'BAD' }) } });
  const res = await run([r]);
  assert.equal(res.problems.length, 2);
  assert.ok(res.problems.every(p => p.includes('would test nothing')));
});

test('(i) env is visible inside the check and gone after', async () => {
  const r = rule({ check: 'envflag', fixtures: { pass: fixture('i-pass', CLEAN, { env: { [ENV]: '' } }), fail: fixture('i-fail', CLEAN, { env: { [ENV]: 'on' }, expect: 'flag=on' }) } });
  assert.equal(ENV in process.env, false);
  assert.deepEqual((await run([r])).problems, []);
  assert.equal(ENV in process.env, false);
  process.env[ENV] = 'before';
  try {
    assert.deepEqual((await run([r])).problems, []);
    assert.equal(process.env[ENV], 'before');
  } finally { delete process.env[ENV]; }
});

test('(j) a rule without fixtures is skipped and counts in total only; malformed fixture.json is a problem', async () => {
  const bare = rule({ id: 'R91' });
  const judged = { id: 'R92', type: 'judged', level: 'MED', applies_to: ['teaser'] };
  const res = await run([bare, judged]);
  assert.deepEqual(res, { problems: [], covered: 0, total: 1 });
  const d = join(root, 'fx', 'j-bad');
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'linkedin-teaser.md'), CLEAN);
  writeFileSync(join(d, 'fixture.json'), '{ nope');
  const res2 = await run([rule({ fixtures: { pass: 'fx/j-bad', fail: fixture('j-fail', DIRTY, { expect: 'BAD' }) } })]);
  assert.equal(res2.problems.length, 1);
  assert.match(res2.problems[0], /^R90 pass fixture: fixture\.json is not valid JSON/);
});

test('fixturePost maps a fixture directory to a Post', () => {
  const d = join(root, 'fx', 'p-pass');
  mkdirSync(join(d, 'animation'), { recursive: true });
  writeFileSync(join(d, 'fixture.json'), JSON.stringify({ evidence: ['ev.md'] }));
  const p = fixturePost(root, 'fx/p-pass', /** @type {any} */ (rule({ formats: ['linkedin-only'] })));
  assert.deepEqual(p, { slug: 'fixture-R90-p-pass', title: 'fixture R90 p-pass', status: 'draft', dir: 'fx/p-pass', format: 'linkedin-only', evidence: ['fx/p-pass/ev.md'], animation: 'fx/p-pass/animation' });
});
