// @ts-check
// Purpose: tests for the readiness interview: `unwaive`, the question loop converging round by round, and the interview skill file.
// Usage: node --test tools/ci/test/
// Output: node:test results. Every test runs in a temp root with synthetic values; nothing reads the repo's private/ folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import YAML from 'yaml';
import { SUBCOMMANDS } from '../../readiness/readiness.mjs';

const REPO = join(fileURLToPath(import.meta.url), '..', '..', '..', '..');
const CLI = join(REPO, 'tools/readiness/readiness.mjs');
const SKILL = join(REPO, '.claude/skills/readiness-interview/SKILL.md');
const TODAY = '2026-12-17';

/** An empty pack in a temp root: the shipped core slots and limits only, no private folder. */
function tempRoot() {
  const root = mkdtempSync(join(tmpdir(), 'readiness-interview-'));
  mkdirSync(join(root, 'config/readiness'), { recursive: true });
  cpSync(join(REPO, 'config/readiness/core.yaml'), join(root, 'config/readiness/core.yaml'));
  cpSync(join(REPO, 'config/readiness/limits.json'), join(root, 'config/readiness/limits.json'));
  writeFileSync(join(root, 'config/readiness/pack.json'), JSON.stringify({ note: 'synthetic', private_roots: ['private/'], config_files: [] }));
  writeFileSync(join(root, 'data.txt'), 'hello');
  return root;
}
/** @param {string} root @param {string[]} args */
function cli(root, args) {
  const r = spawnSync(process.execPath, [CLI, ...args, '--root', root, '--today', TODAY], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr, all: r.stdout + r.stderr };
}
/** @param {string} root @param {string} slot @param {any} value @param {string} [words] */
const answer = (root, slot, value, words = 'yes') => cli(root, ['answer', slot, '--value', JSON.stringify(value), '--words', words, '--source', 'interview 2026-12-17']);
/** @param {string} root @returns {{id: string, problem: string|null}[]} */
const frontier = root => JSON.parse(cli(root, ['frontier', '--json']).out);

/** Valid synthetic values for the ten core slots. */
const VALUES = {
  purpose: 'Teach admins one new feature each week in a short post',
  audience: 'IT admins at mid-size companies',
  'unit.of_work': { name: 'episode', outputs: ['post', 'video'] },
  sources: [{ kind: 'notes', path: 'data.txt' }],
  never_appear: ['customer names'],
  'human.gates': [{ name: 'final review', who: 'the editor' }],
  'done.criteria': [{ criterion: 'the editor approved it', home: { kind: 'human', ref: 'final review' } }],
  'publish.destination': { post: { to: 'the company page', who: 'the editor' }, video: { to: 'the academy', who: 'the producer' } },
  'success.measure': { measure: 'saves per post', where: 'the analytics export' },
  'run.budget': { per_run_tokens: 500000, calls_per_run: 30 },
};
const SLOT_DEPENDS = Object.fromEntries(YAML.parse(readFileSync(join(REPO, 'config/readiness/core.yaml'), 'utf8')).slots.map((/** @type {any} */ s) => [s.id, s.depends_on || []]));

/** An answers file with comments, spacing and a waiver in the middle of two others. */
function setupWaived() {
  const root = tempRoot();
  assert.equal(cli(root, ['init', '--pack', 'demo']).code, 0);
  assert.equal(answer(root, 'purpose', VALUES.purpose).code, 0);
  assert.equal(cli(root, ['waive', 'success.measure', '--reason', 'no analytics yet', '--review-by', '2027-03-31']).code, 0);
  assert.equal(cli(root, ['waive', 'never_appear', '--reason', 'nothing to hide yet', '--review-by', '2027-02-01']).code, 0);
  return root;
}

// ── (a) unwaive ──
test('(a) unwaive removes the waiver and leaves every other byte alone; then answer works', () => {
  const root = setupWaived();
  const file = join(root, 'pack.answers.yaml');
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  const at = lines.findIndex(l => l.startsWith('  success.measure:'));
  assert.ok(at > 0);
  const next = lines.findIndex((l, i) => i > at && /^ {2}\S/.test(l));
  const expected = [...lines.slice(0, at), ...lines.slice(next)].join('\n');
  const r = cli(root, ['unwaive', 'success.measure']);
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /^UNWAIVE success\.measure removed\nSTATUS success\.measure missing/m);
  assert.equal(readFileSync(file, 'utf8'), expected);
  assert.equal(answer(root, 'success.measure', VALUES['success.measure']).code, 0);
});

test('(a) unwaive of the only waiver leaves a file that still parses with no waivers', () => {
  const root = tempRoot();
  cli(root, ['init', '--pack', 'demo']);
  cli(root, ['waive', 'never_appear', '--reason', 'r', '--review-by', '2027-02-01']);
  assert.equal(cli(root, ['unwaive', 'never_appear']).code, 0);
  const doc = YAML.parse(readFileSync(join(root, 'pack.answers.yaml'), 'utf8'));
  assert.deepEqual(doc.waivers ?? {}, {});
});

test('(a) unwaive with no waiver exits 1; an unknown slot exits 2', () => {
  const root = setupWaived();
  const before = readFileSync(join(root, 'pack.answers.yaml'), 'utf8');
  const none = cli(root, ['unwaive', 'audience']);
  assert.equal(none.code, 1);
  assert.match(none.out, /^UNWAIVE REFUSED audience: has no waiver/);
  const unknown = cli(root, ['unwaive', 'no.such.slot']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.err, /no slot "no\.such\.slot"/);
  assert.equal(readFileSync(join(root, 'pack.answers.yaml'), 'utf8'), before);
});

// ── (b) the loop converges ──
test('(b) the loop converges: each round holds only settled-prerequisite slots, round 2 is done.criteria and publish.destination, the gate passes', () => {
  const root = tempRoot();
  assert.equal(cli(root, ['init', '--pack', 'demo']).code, 0);
  /** @type {string[][]} */ const rounds = [];
  const settled = new Set();
  for (let i = 0; i < 4; i++) {
    const f = frontier(root);
    if (!f.length) break;
    rounds.push(f.map(q => q.id));
    for (const q of f) assert.ok(SLOT_DEPENDS[q.id].every((/** @type {string} */ d) => settled.has(d)), `${q.id} asked before ${SLOT_DEPENDS[q.id]} settled`);
    for (const q of f) { const r = answer(root, q.id, /** @type {any} */ (VALUES)[q.id]); assert.equal(r.code, 0, r.all); }
    for (const q of f) settled.add(q.id);
  }
  assert.ok(rounds.length <= 3, `took ${rounds.length} rounds`);
  assert.deepEqual([...rounds[1]].sort(), ['done.criteria', 'publish.destination']);
  assert.deepEqual(frontier(root), []);
  assert.equal(cli(root, ['frontier']).code, 0);
  const gate = spawnSync(process.execPath, [CLI, join(root, 'pack.answers.yaml'), '--root', root, '--today', TODAY], { encoding: 'utf8' });
  assert.equal(gate.status, 0, gate.stdout);
  if (process.env.SER_R3_ROUNDS) console.log(`ROUNDS ${JSON.stringify(rounds)}`);
});

// ── (c) a refused value comes back ──
test('(c) a refused value is asked again next round; an answer that later fails comes back with its problem', () => {
  const root = tempRoot();
  cli(root, ['init', '--pack', 'demo']);
  assert.ok(frontier(root).some(q => q.id === 'purpose'));
  const r = answer(root, 'purpose', 'x');
  assert.equal(r.code, 1);
  assert.match(r.out, /^ANSWER REFUSED purpose:/);
  assert.match(r.out, /\nHINT /);
  assert.ok(frontier(root).some(q => q.id === 'purpose'), 'a refused value is not written, so the question stays in the next round');
  // a value the CLI accepted, whose file then goes missing: the slot returns to the frontier carrying its problem
  assert.equal(answer(root, 'sources', VALUES.sources).code, 0);
  assert.ok(!frontier(root).some(q => q.id === 'sources'));
  unlinkSync(join(root, 'data.txt'));
  const again = frontier(root).find(q => q.id === 'sources');
  assert.ok(again && again.problem, 'the failing slot is in the frontier with its problem');
});

// ── (d) the skill file ──
test('(d) the skill file: frontmatter parses, is operator-invoked only, names real commands, uses no subagent', () => {
  const text = readFileSync(SKILL, 'utf8');
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(m, 'frontmatter present');
  const fm = YAML.parse(m[1]);
  assert.equal(fm.name, 'readiness-interview');
  assert.ok(typeof fm.description === 'string' && fm.description.length > 20);
  assert.equal(fm['disable-model-invocation'], true);
  assert.ok(fm['argument-hint']);
  const named = [...text.matchAll(/readiness\.mjs"?\s+([a-z][a-z-]*)/g)].map(x => x[1]);
  assert.ok(named.length >= 3, 'it names CLI commands');
  for (const c of named) assert.ok(SUBCOMMANDS.includes(c), `${c} is a readiness command`);
  assert.doesNotMatch(text, /agent/i, 'the skill names no subagent or Agent tool');
});
