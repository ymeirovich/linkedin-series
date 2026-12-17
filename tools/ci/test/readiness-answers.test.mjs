// @ts-check
// Purpose: tests for the readiness interview commands: next, frontier, init, answer, waive, private folders, regen, coverage (tools/readiness/).
// Usage: node --test tools/ci/test/
// Output: node:test results. Every test runs in a temp root with synthetic files; nothing reads the repo's private/ folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import YAML from 'yaml';
import { evaluate, loadSlots } from '../../readiness/readiness.mjs';

const REPO = join(fileURLToPath(import.meta.url), '..', '..', '..', '..');
const CLI = join(REPO, 'tools/readiness/readiness.mjs');
const TODAY = '2026-12-17';
const SENTINEL = 'SENTINEL-9f3a-never-print-me';
const PACK_JSON = JSON.stringify({ note: 'synthetic', private_roots: ['private/'], config_files: [] });

/** A temp root holding the shipped slot config; `files` adds or overrides paths (string = text). @param {Record<string, string>} [files] */
function tempRoot(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'readiness-answers-'));
  mkdirSync(join(root, 'config/readiness'), { recursive: true });
  cpSync(join(REPO, 'config/readiness/core.yaml'), join(root, 'config/readiness/core.yaml'));
  cpSync(join(REPO, 'config/readiness/limits.json'), join(root, 'config/readiness/limits.json'));
  writeFileSync(join(root, 'data.txt'), 'hello');
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(root, rel, '..'), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}
/** Run the CLI: `args` first (a subcommand), then the root and today. @param {string} root @param {string[]} args */
function cli(root, args) {
  const r = spawnSync(process.execPath, [CLI, ...args, '--root', root, '--today', TODAY], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr, all: r.stdout + r.stderr };
}
const a = (/** @type {any} */ value) => ({ value, said_on: '2026-12-10' });
/** A full, valid synthetic answers document for the ten core slots. */
function fullDoc() {
  return {
    pack: 'demo-pack',
    modules: [],
    answers: {
      purpose: a('Teach admins one new feature each week in a short post'),
      audience: a('IT admins at mid-size companies'),
      'unit.of_work': a({ name: 'episode', outputs: ['post', 'video'] }),
      sources: a([{ kind: 'notes', path: 'data.txt' }]),
      never_appear: a(['customer names']),
      'human.gates': a([{ name: 'final review', who: 'the editor' }]),
      'done.criteria': a([{ criterion: 'the editor approved it', home: { kind: 'human', ref: 'final review' } }]),
      'publish.destination': a({ post: { to: 'the company page', who: 'the editor' }, video: { to: 'the academy', who: 'the producer' } }),
      'success.measure': a({ measure: 'saves per post', where: 'the analytics export' }),
      'run.budget': a({ per_run_tokens: 500000, calls_per_run: 30 }),
    },
    waivers: {},
  };
}
/** @param {any} doc @param {(d: any) => void} edit */
const edited = (doc, edit) => { const d = structuredClone(doc); edit(d); return d; };
/** @param {string} root @param {any} doc */
const writeAnswers = (root, doc) => writeFileSync(join(root, 'pack.answers.yaml'), typeof doc === 'string' ? doc : YAML.stringify(doc));
const readAnswers = (/** @type {string} */ root) => readFileSync(join(root, 'pack.answers.yaml'), 'utf8');
const ids = (/** @type {string} */ out) => [...out.matchAll(/^(?:NEXT|FRONTIER) (\S+) \(/gm)].map(m => m[1]);

// ── (a) next ──
test('(a) next with no answers file starts at the first must slot and exits 1', () => {
  const r = cli(tempRoot(), ['next']);
  assert.equal(r.code, 1);
  assert.match(r.out, /^NEXT purpose \(must\)\nWhat is this process for/);
});

test('(a) next honours depends_on: done.criteria waits for human.gates', () => {
  const root = tempRoot();
  writeAnswers(root, edited(fullDoc(), d => { delete d.answers['human.gates']; delete d.answers['done.criteria']; }));
  assert.deepEqual(ids(cli(root, ['next']).out), ['human.gates']);
  assert.ok(!ids(cli(root, ['frontier']).out).includes('done.criteria'));
  writeAnswers(root, edited(fullDoc(), d => { delete d.answers['done.criteria']; }));
  assert.deepEqual(ids(cli(root, ['next']).out), ['done.criteria']);
});

test('(a) next offers must slots before should slots, each in slot-file order', () => {
  const root = tempRoot();
  // success.measure (should) comes before run.budget (must) in the slot file; the must slot is still asked first
  writeAnswers(root, edited(fullDoc(), d => { delete d.answers['success.measure']; delete d.answers['run.budget']; }));
  assert.deepEqual(ids(cli(root, ['frontier']).out), ['run.budget', 'success.measure']);
  assert.deepEqual(ids(cli(root, ['next']).out), ['run.budget']);
});

test('(a) a failing answer shows its problem and the reject hint', () => {
  const root = tempRoot();
  writeAnswers(root, edited(fullDoc(), d => { d.answers.purpose = a('too short'); }));
  const r = cli(root, ['next']);
  assert.equal(r.code, 1);
  assert.match(r.out, /^NEXT purpose \(must\)\n.*\nPROBLEM needs a text of at least 8 words\nHINT Say what the process produces/);
});

test('(a) next exits 0 with NEXT none: PASS; exits 2 on an unreadable file; exits 1 when a blocker has no question', () => {
  const root = tempRoot();
  writeAnswers(root, fullDoc());
  const pass = cli(root, ['next']);
  assert.equal(pass.code, 0);
  assert.equal(pass.out.trim(), 'NEXT none: PASS');
  writeAnswers(root, edited(fullDoc(), d => { d.answers.bogus = a('x'); }));
  const stuck = cli(root, ['next']);
  assert.equal(stuck.code, 1);
  assert.match(stuck.out, /^NEXT none: FAIL.*bogus/);
  writeAnswers(root, 'answers: [unclosed');
  assert.equal(cli(root, ['next']).code, 2);
  assert.equal(cli(root, ['next', '--bogus']).code, 2);
});

test('(a) evaluate returns a status for every slot, in slot order; the other return fields are unchanged', () => {
  const root = tempRoot();
  const doc = edited(fullDoc(), d => {
    d.answers.purpose = a('too short');
    delete d.answers.audience;
    d.waivers.never_appear = { reason: 'later', review_by: '2027-03-31' };
    delete d.answers.never_appear;
    d.answers['human.gates'] = a([{ name: 'x' }]);
  });
  const r = evaluate(doc, loadSlots(root, []), { root, today: TODAY, limits: { max_calls_per_run: 40 } });
  assert.deepEqual(r.slots.map(s => s.id), loadSlots(root, []).map(s => s.id));
  const status = Object.fromEntries(r.slots.map(s => [s.id, s.status]));
  assert.equal(status.purpose, 'failing');
  assert.equal(status.audience, 'missing');
  assert.equal(status.never_appear, 'waived');
  assert.equal(status['human.gates'], 'failing');
  assert.equal(status['done.criteria'], 'waiting');
  assert.equal(status.sources, 'ok');
  assert.deepEqual(Object.keys(r).sort(), ['blockers', 'must', 'notes', 'should', 'slots', 'verdict', 'waived', 'warnings']);
});

// ── (b) frontier ──
test('(b) frontier lists every askable slot and leaves out the ones that wait', () => {
  const root = tempRoot();
  const r = cli(root, ['frontier']);
  assert.equal(r.code, 1);
  assert.deepEqual(ids(r.out), ['purpose', 'audience', 'unit.of_work', 'sources', 'never_appear', 'human.gates', 'run.budget', 'success.measure']);
  // done.criteria and publish.destination wait for human.gates and unit.of_work
  writeAnswers(root, edited(fullDoc(), d => { d.answers['human.gates'] = a([{ name: 'x' }]); delete d.answers['unit.of_work']; delete d.answers['done.criteria']; delete d.answers['publish.destination']; }));
  assert.deepEqual(ids(cli(root, ['frontier']).out), ['unit.of_work', 'human.gates']);
});

test('(b) frontier --json is a list of {id, level, ask, reject_hint, problem}', () => {
  const root = tempRoot();
  writeAnswers(root, edited(fullDoc(), d => { d.answers.audience = a('x'); delete d.answers.purpose; }));
  const r = cli(root, ['frontier', '--json']);
  const list = JSON.parse(r.out);
  assert.equal(r.code, 1);
  assert.deepEqual(list.map((/** @type {any} */ q) => q.id), ['purpose', 'audience']);
  for (const q of list) assert.deepEqual(Object.keys(q), ['id', 'level', 'ask', 'reject_hint', 'problem']);
  assert.equal(list[0].problem, null);
  assert.match(list[1].problem, /at least 3 words/);
  writeAnswers(root, fullDoc());
  const pass = cli(root, ['frontier', '--json']);
  assert.equal(pass.code, 0);
  assert.deepEqual(JSON.parse(pass.out), []);
  assert.equal(JSON.parse(cli(root, ['next', '--json']).out).verdict, 'PASS');
});

// ── (d) private folders ──
const privateDoc = (/** @type {string} */ srcPath) => edited(fullDoc(), d => {
  d.answers.sources = a([{ kind: 'private', path: srcPath }]);
  d.answers.never_appear = a([{ private_ref: 'private/list.json', key: 'items' }, 'a plain item']);
});
const privateFiles = { 'config/readiness/pack.json': PACK_JSON, 'private/list.json': JSON.stringify({ items: [SENTINEL, 'second'] }), 'private/notes.txt': `${SENTINEL} notes` };

test('(d) private root present and files present: checked as usual, a count note, no value printed', () => {
  const root = tempRoot(privateFiles);
  writeAnswers(root, privateDoc('private/notes.txt'));
  const r = cli(root, []);
  assert.equal(r.code, 0);
  assert.match(r.out, /^READINESS PASS /);
  assert.match(r.out, /never_appear: private\/list.json key items: 2 items/);
  assert.doesNotMatch(r.all, new RegExp(SENTINEL));
});

test('(d) private root absent (as on GitHub): a note for each private path, and PASS', () => {
  const root = tempRoot({ 'config/readiness/pack.json': PACK_JSON });
  writeAnswers(root, privateDoc('private/notes.txt'));
  const r = cli(root, []);
  assert.equal(r.code, 0);
  assert.match(r.out, /sources: private, not checked here: private\/notes.txt/);
  assert.match(r.out, /never_appear: private, not checked here: private\/list.json/);
});

test('(d) private root present but a file missing, or the key empty: a blocker', () => {
  const root = tempRoot({ ...privateFiles });
  writeAnswers(root, privateDoc('private/missing.txt'));
  const missing = cli(root, []);
  assert.equal(missing.code, 1);
  assert.match(missing.out, /private\/missing.txt does not exist/);
  writeAnswers(root, edited(privateDoc('private/notes.txt'), d => { d.answers.never_appear = a([{ private_ref: 'private/list.json', key: 'nothing' }]); }));
  const noKey = cli(root, []);
  assert.equal(noKey.code, 1);
  assert.match(noKey.out, /no non-empty list at key nothing/);
  const bad = tempRoot({ ...privateFiles, 'private/list.json': `${SENTINEL} {not json` });
  writeAnswers(bad, privateDoc('private/notes.txt'));
  const notJson = cli(bad, []);
  assert.equal(notJson.code, 1);
  assert.match(notJson.out, /not valid JSON/);
  assert.doesNotMatch(notJson.all, new RegExp(SENTINEL));
});

test('(d) a private_ref to a public path is a blocker, also through ..', () => {
  const root = tempRoot({ ...privateFiles, 'public.json': JSON.stringify({ items: ['x'] }) });
  for (const ref of ['public.json', 'private/../public.json']) {
    writeAnswers(root, edited(privateDoc('private/notes.txt'), d => { d.answers.never_appear = a([{ private_ref: ref, key: 'items' }]); }));
    const r = cli(root, []);
    assert.equal(r.code, 1, ref);
    assert.match(r.out, /is not a private path/);
  }
  const noRoots = tempRoot({ 'private/list.json': JSON.stringify({ items: ['x'] }) });
  writeAnswers(noRoots, privateDoc('data.txt'));
  assert.match(cli(noRoots, []).out, /is not a private path/);
});

test('(d) a sentinel in the private list never reaches stdout, a report, the answers file or any command output', () => {
  const root = tempRoot(privateFiles);
  writeAnswers(root, privateDoc('private/notes.txt'));
  const reportPath = join(root, 'report.md');
  const outputs = [cli(root, [join(root, 'pack.answers.yaml'), '--report', reportPath]), cli(root, ['next']), cli(root, ['frontier', '--json'])];
  for (const o of outputs) assert.doesNotMatch(o.all, new RegExp(SENTINEL));
  assert.ok(existsSync(reportPath));
  assert.doesNotMatch(readFileSync(reportPath, 'utf8'), new RegExp(SENTINEL));
  assert.doesNotMatch(readAnswers(root), new RegExp(SENTINEL));
});

// ── (h) import boundary ──
test('(h) both files in tools/readiness/ import only node built-ins and yaml', () => {
  const dir = join(REPO, 'tools/readiness');
  const files = readdirSync(dir).filter(n => n.endsWith('.mjs'));
  assert.deepEqual(files.sort(), ['readiness.mjs']);
  for (const f of files) {
    const src = readFileSync(join(dir, f), 'utf8');
    const specs = [...src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
    assert.ok(specs.length > 0, `${f} has imports`);
    for (const s of specs) {
      assert.ok(s.startsWith('node:') || s === 'yaml' || s.startsWith('./'), `${f} imports ${s}`);
      assert.doesNotMatch(s, /tools\/ci|\.\.\//);
    }
    assert.doesNotMatch(src, /tools\/ci\//, `${f} mentions tools/ci/ in code`);
  }
});
