// @ts-check
// Purpose: tests for tools/readiness/readiness.mjs (slot schema, four threshold kinds, waivers, config-only slots, report, exit codes).
// Usage: node --test tools/ci/test/
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import YAML from 'yaml';
import { evaluate, loadSlots, renderReport, validateSlots } from '../../readiness/readiness.mjs';

const REPO = join(fileURLToPath(import.meta.url), '..', '..', '..', '..');
const CLI = join(REPO, 'tools/readiness/readiness.mjs');
const TODAY = '2026-12-17';

/** A temp root holding the shipped slot config; `files` adds or overrides paths (string = text). @param {Record<string, string>} [files] */
function tempRoot(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'readiness-'));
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

/** Write the doc as pack.answers.yaml in `root` and run the CLI. @param {string} root @param {any} doc @param {string[]} [flags] */
function runCli(root, doc, flags = []) {
  const file = join(root, 'pack.answers.yaml');
  writeFileSync(file, typeof doc === 'string' ? doc : YAML.stringify(doc));
  return spawnSync(process.execPath, [CLI, file, '--root', root, '--today', TODAY, ...flags], { encoding: 'utf8' });
}
/** In-process evaluation against the shipped slots. @param {any} doc @param {string} [root] */
function check(doc, root = tempRoot()) {
  return evaluate(doc, loadSlots(root, []), { root, today: TODAY, limits: { max_calls_per_run: 40 } });
}
const problemFor = (/** @type {any} */ r, /** @type {string} */ id) => [...r.blockers, ...r.warnings].find(p => p.slot === id);

// ── (a) slot files ──
test('(a) the shipped core.yaml validates and holds the ten core slots', () => {
  const slots = loadSlots(REPO, []);
  assert.deepEqual(validateSlots(slots), []);
  assert.equal(slots.length, 10);
});

test('(a) a missing field, a duplicate id, an unknown validator, an unknown depends_on and a cycle each give a problem and exit 2', () => {
  const good = YAML.parse(readFileSync(join(REPO, 'config/readiness/core.yaml'), 'utf8'));
  /** @type {[string, (d: any) => void, RegExp][]} */
  const cases = [
    ['missing field', d => { delete d.slots[0].reject_hint; }, /missing field reject_hint/],
    ['duplicate id', d => { d.slots[1].id = d.slots[0].id; }, /duplicate id/],
    ['unknown validator', d => { d.slots[0].validate = [{ nonsense: {} }]; }, /unknown validator nonsense/],
    ['unknown depends_on', d => { d.slots[0].depends_on = ['nowhere']; }, /names no slot: nowhere/],
    ['cycle', d => { d.slots[0].depends_on = ['audience']; d.slots[1].depends_on = ['purpose']; }, /dependency cycle/],
    ['unknown level', d => { d.slots[0].level = 'could'; }, /unknown level/],
    ['malformed writes', d => { d.slots[0].writes = { file: 'x' }; }, /writes must be/],
  ];
  for (const [name, edit, re] of cases) {
    const doc = edited(good, edit);
    assert.match(validateSlots(doc.slots).join('\n'), re, name);
    const root = tempRoot({ 'config/readiness/core.yaml': YAML.stringify(doc) });
    const r = runCli(root, fullDoc());
    assert.equal(r.status, 2, name);
    assert.doesNotMatch(r.stdout + r.stderr, /PASS/, name);
  }
});

// ── (b) present ──
test('(b) an unanswered must slot fails with its reject_hint; an unanswered should slot only warns', () => {
  const noPurpose = check(edited(fullDoc(), d => { delete d.answers.purpose; }));
  assert.equal(noPurpose.verdict, 'FAIL');
  assert.equal(problemFor(noPurpose, 'purpose')?.ask, loadSlots(REPO, []).find(s => s.id === 'purpose')?.reject_hint);
  const noMeasure = check(edited(fullDoc(), d => { delete d.answers['success.measure']; }));
  assert.equal(noMeasure.verdict, 'PASS');
  assert.equal(noMeasure.warnings.length, 1);
  assert.equal(noMeasure.blockers.length, 0);
});

// ── (c) waivers ──
test('(c) waivers: a dated waiver with a reason is waived; expired, no reason, or beside an answer is a blocker', () => {
  const waive = (/** @type {any} */ w, /** @type {boolean} */ keepAnswer = false) => edited(fullDoc(), d => {
    if (!keepAnswer) delete d.answers.audience;
    d.waivers.audience = w;
  });
  const ok = check(waive({ reason: 'audience comes later', review_by: '2027-03-31' }));
  assert.equal(ok.verdict, 'PASS');
  assert.equal(ok.waived, 1);
  assert.equal(check(waive({ reason: 'audience comes later', review_by: TODAY })).verdict, 'PASS'); // today is still inside
  assert.match(problemFor(check(waive({ reason: 'x', review_by: '2026-12-16' })), 'audience').problem, /expired/);
  assert.match(problemFor(check(waive({ review_by: '2027-03-31' })), 'audience').problem, /no reason/);
  assert.match(problemFor(check(waive({ reason: 'x', review_by: '2027-02-30' })), 'audience').problem, /review_by/);
  const both = check(waive({ reason: 'x', review_by: '2027-03-31' }, true));
  assert.equal(both.verdict, 'FAIL');
  assert.match(problemFor(both, 'audience').problem, /an answer and a waiver/);
  // on a should slot a waiver problem is a warning
  const should = check(edited(fullDoc(), d => { delete d.answers['success.measure']; d.waivers['success.measure'] = { review_by: '2027-03-31' }; }));
  assert.equal(should.verdict, 'PASS');
  assert.equal(should.warnings.length, 1);
});

// ── (d) valid ──
test('(d) text too short and one_of outside the list fail; the same answers pass when right', () => {
  assert.match(problemFor(check(edited(fullDoc(), d => { d.answers.purpose = a('too short'); })), 'purpose').problem, /at least 8 words/);
  const slots = [{ id: 'mode', ask: 'Which mode?', level: 'must', validate: [{ one_of: { values: ['a', 'b'] } }], reject_hint: 'Pick a or b.', writes: null, depends_on: [] }];
  const run = (/** @type {string} */ v) => evaluate({ answers: { mode: a(v) } }, /** @type {any} */ (slots), { root: tempRoot(), today: TODAY, limits: {} });
  assert.equal(run('a').verdict, 'PASS');
  assert.match(problemFor(run('c'), 'mode').problem, /not one of a, b/);
});

test('(d) an answer without said_on is a blocker on a must slot and a warning on a should slot', () => {
  const noDate = check(edited(fullDoc(), d => { delete d.answers.audience.said_on; }));
  assert.equal(noDate.verdict, 'FAIL');
  assert.match(problemFor(noDate, 'audience').problem, /said_on/);
  const should = check(edited(fullDoc(), d => { delete d.answers['success.measure'].said_on; }));
  assert.equal(should.verdict, 'PASS');
  assert.equal(should.warnings.length, 1);
});

test('(d) an answer or waiver naming no slot is a blocker', () => {
  const r = check(edited(fullDoc(), d => { d.answers.ghost = a('x'); }));
  assert.equal(r.verdict, 'FAIL');
  assert.match(problemFor(r, 'ghost').problem, /no slot/);
});

test('(d) sources_exist: a missing path, a path escaping the root and a wrong sha256 fail; a url is a note', () => {
  const sourcesOf = (/** @type {any[]} */ list) => check(edited(fullDoc(), d => { d.answers.sources = a(list); }));
  assert.equal(sourcesOf([{ kind: 'notes', path: 'data.txt' }]).verdict, 'PASS');
  const sha = createHash('sha256').update('hello').digest('hex');
  assert.equal(sourcesOf([{ kind: 'notes', path: 'data.txt', sha256: sha }]).verdict, 'PASS');
  assert.match(problemFor(sourcesOf([{ kind: 'notes', path: 'nope.txt' }]), 'sources').problem, /does not exist/);
  assert.match(problemFor(sourcesOf([{ kind: 'notes', path: '../x' }]), 'sources').problem, /outside the pack root/);
  assert.match(problemFor(sourcesOf([{ kind: 'notes', path: 'data.txt', sha256: 'ab'.repeat(32) }]), 'sources').problem, /sha256 does not match/);
  assert.match(problemFor(sourcesOf([{ kind: 'notes' }]), 'sources').problem, /path or a url/);
  const url = sourcesOf([{ kind: 'web', url: 'https://example.com/spec' }]);
  assert.equal(url.verdict, 'PASS');
  assert.equal(url.blockers.length, 0);
  assert.match(url.notes.join('\n'), /sources: source 1: url https:\/\/example\.com\/spec not fetched, unverified/);
});

// ── (e) sufficient ──
test('(e) min_items: an empty never_appear list fails, one item passes', () => {
  assert.match(problemFor(check(edited(fullDoc(), d => { d.answers.never_appear = a([]); })), 'never_appear').problem, /at least 1 item/);
  assert.equal(check(fullDoc()).verdict, 'PASS');
});

// ── (f) consistent ──
test('(f) a human home naming no gate fails', () => {
  const r = check(edited(fullDoc(), d => { d.answers['done.criteria'] = a([{ criterion: 'checked', home: { kind: 'human', ref: 'no such gate' } }]); }));
  assert.match(problemFor(r, 'done.criteria').problem, /human gate "no such gate" is not in human.gates/);
  assert.equal(check(edited(fullDoc(), d => { d.answers['done.criteria'] = a([{ criterion: 'lint passes', home: { kind: 'check', ref: 'slop-lint' } }]); })).verdict, 'PASS');
  assert.match(problemFor(check(edited(fullDoc(), d => { d.answers['done.criteria'] = a([{ criterion: 'x', home: { kind: 'vibes', ref: 'y' } }]); })), 'done.criteria').problem, /home must be/);
});

test('(f) an output with no destination and a destination for an unknown output fail', () => {
  const noDest = check(edited(fullDoc(), d => { delete d.answers['publish.destination'].value.video; }));
  assert.match(problemFor(noDest, 'publish.destination').problem, /no destination.*video/);
  const extra = check(edited(fullDoc(), d => { d.answers['publish.destination'].value.podcast = { to: 'x', who: 'y' }; }));
  assert.match(problemFor(extra, 'publish.destination').problem, /not in unit.of_work: podcast/);
});

test('(f) within_limits: 41 calls fails, 40 passes', () => {
  const calls = (/** @type {number} */ n) => check(edited(fullDoc(), d => { d.answers['run.budget'] = a({ per_run_tokens: 100, calls_per_run: n }); }));
  assert.equal(calls(40).verdict, 'PASS');
  assert.match(problemFor(calls(41), 'run.budget').problem, /41 is above the limit of 40/);
  assert.match(problemFor(check(edited(fullDoc(), d => { d.answers['run.budget'] = a({ per_run_tokens: -5, calls_per_run: 3 }); })), 'run.budget').problem, /per_run_tokens/);
});

test('(f) a consistent check whose other slot is unanswered or failing says "waits for <slot>"', () => {
  const noGates = check(edited(fullDoc(), d => { delete d.answers['human.gates']; }));
  assert.match(problemFor(noGates, 'done.criteria').problem, /^waits for human\.gates$/);
  const badUnit = check(edited(fullDoc(), d => { d.answers['unit.of_work'] = a({ name: 'episode' }); }));
  assert.match(problemFor(badUnit, 'publish.destination').problem, /^waits for unit\.of_work$/);
});

// ── (g) config only ──
test('(g) a new slot in core.yaml and a module file need config only; the module is evaluated only when named', () => {
  const core = YAML.parse(readFileSync(join(REPO, 'config/readiness/core.yaml'), 'utf8'));
  core.slots.push({ id: 'tone', ask: 'What tone?', level: 'must', validate: [{ text: { min_words: 2 } }], reject_hint: 'Say the tone in two words.', writes: null, depends_on: [] });
  const demo = { schema_version: 1, note: 'demo module', slots: [{ id: 'demo.region', ask: 'Which region?', level: 'must', validate: [{ one_of: { values: ['emea', 'amer'] } }], reject_hint: 'Pick emea or amer.', writes: null, depends_on: [] }] };
  const root = tempRoot({ 'config/readiness/core.yaml': YAML.stringify(core), 'config/readiness/modules/demo.yaml': YAML.stringify(demo) });
  const base = edited(fullDoc(), d => { d.answers.tone = a('plain and warm'); });
  const without = runCli(root, base);
  assert.equal(without.status, 0, without.stdout + without.stderr);
  assert.match(without.stdout, /must 10\/10/); // the nine core must slots plus tone
  const withModule = runCli(root, edited(base, d => { d.modules = ['demo']; }));
  assert.equal(withModule.status, 1);
  assert.match(withModule.stdout, /demo\.region/);
  const answered = runCli(root, edited(base, d => { d.modules = ['demo']; d.answers['demo.region'] = a('emea'); }));
  assert.equal(answered.status, 0, answered.stdout);
  const unknown = runCli(root, edited(base, d => { d.modules = ['nope']; }));
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown module "nope"/);
  assert.doesNotMatch(unknown.stdout + unknown.stderr, /PASS/);
});

// ── (h) full run, exit codes, determinism ──
test('(h) a full synthetic answers file passes with exit 0; one must slot removed fails with exit 1; reports are byte-identical', () => {
  const root = tempRoot();
  const pass = runCli(root, fullDoc());
  assert.equal(pass.status, 0, pass.stdout + pass.stderr);
  assert.match(pass.stdout, /^READINESS PASS must 9\/9 should 1\/1 waived 0 blockers 0\n/);
  const fail = runCli(root, edited(fullDoc(), d => { delete d.answers['run.budget']; }));
  assert.equal(fail.status, 1);
  assert.match(fail.stdout, /^READINESS FAIL must 8\/9 should 1\/1 waived 0 blockers 1\n/);
  assert.match(fail.stdout, /\| run\.budget \| must \| present \| not answered \|/);
  const one = join(root, 'one.md');
  const two = join(root, 'two.md');
  runCli(root, fullDoc(), ['--report', one]);
  runCli(root, fullDoc(), ['--report', two]);
  assert.equal(readFileSync(one, 'utf8'), readFileSync(two, 'utf8'));
  assert.match(readFileSync(one, 'utf8'), /^# Readiness: demo-pack — PASS\n\nmust 9\/9 · should 1\/1 · waived 0 · blockers 0 · warnings 0\n/);
  const r1 = renderReport(check(fullDoc()), 'p');
  assert.equal(r1, renderReport(check(fullDoc()), 'p'));
});

test('(h) the report lists blockers before warnings in slot-file order', () => {
  const r = check(edited(fullDoc(), d => { delete d.answers['success.measure']; delete d.answers['run.budget']; delete d.answers.purpose; }));
  assert.deepEqual([...r.blockers, ...r.warnings].map(p => p.slot), ['purpose', 'run.budget', 'success.measure']);
  assert.match(renderReport(r, 'p'), /\| Slot \| Level \| Kind \| Problem \| Ask instead \|/);
});

// ── (i) errors ──
test('(i) every error path exits 2 and never prints PASS', () => {
  const root = tempRoot();
  /** @type {[string, import('node:child_process').SpawnSyncReturns<string>][]} */
  const runs = [
    ['no answers file', spawnSync(process.execPath, [CLI, '--root', root], { encoding: 'utf8' })],
    ['YAML that does not parse', runCli(root, 'answers: [unclosed\n  - x: : :')],
    ['not a mapping', runCli(root, '- just\n- a list\n')],
    ['bad --today', runCli(root, fullDoc(), ['--today', '2026-13-40'])],
    ['unknown option', runCli(root, fullDoc(), ['--bogus'])],
    ['modules not a list', runCli(root, { pack: 'p', modules: 'demo', answers: {} })],
    ['unknown module', runCli(root, { pack: 'p', modules: ['ghost'], answers: {} })],
  ];
  for (const [name, r] of runs) {
    assert.equal(r.status, 2, `${name}: ${r.stdout}${r.stderr}`);
    assert.doesNotMatch(r.stdout + r.stderr, /PASS/, name);
  }
  assert.match(runs[0][1].stderr, /no pack\.answers\.yaml: the interview writes it \(SER-R2\/R3\)/);
  const noLimits = tempRoot();
  writeFileSync(join(noLimits, 'config/readiness/limits.json'), '{}');
  assert.equal(runCli(noLimits, fullDoc()).status, 2);
});

// ── (j) import boundary ──
/** Problems with the imports in one source: only node built-ins, yaml and ./<file>.mjs siblings; every import( takes a string literal. @param {string} name @param {string} src @param {string[]} siblings */
function boundaryProblems(name, src, siblings) {
  const problems = [];
  const specs = [...src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
  for (const s of specs) {
    const sibling = /^\.\/[a-z0-9-]+\.mjs$/.test(s) && siblings.includes(s.slice(2));
    if (!(s.startsWith('node:') || s === 'yaml' || sibling)) problems.push(`${name} imports ${s}`);
  }
  for (const m of src.matchAll(/\bimport\s*\(\s*(.?)/g)) if (m[1] !== "'" && m[1] !== '"') problems.push(`${name} has an import( whose argument is not a string literal`);
  return problems;
}
test('(j) tools/readiness/ imports only node built-ins, yaml and its own files; no import( takes a computed specifier', () => {
  const dir = join(REPO, 'tools/readiness');
  const files = readdirSync(dir).filter(n => n.endsWith('.mjs'));
  for (const f of files) {
    const src = readFileSync(join(dir, f), 'utf8');
    assert.ok([...src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].length > 0, `${f} has imports`);
    assert.deepEqual(boundaryProblems(f, src, files), []);
    assert.doesNotMatch(src, /tools\/ci\/|\.\.\/ci/, `${f} mentions tools/ci/ in code`);
  }
  // a synthetic source proves the check itself: a computed specifier hides an import, so it is caught
  const computed = "import { x } from 'yaml';\nconst A = await import(new URL('./answers.mjs', import.meta.url).href);\n";
  assert.deepEqual(boundaryProblems('synthetic.mjs', computed, ['answers.mjs']), ['synthetic.mjs has an import( whose argument is not a string literal']);
  assert.deepEqual(boundaryProblems('synthetic.mjs', "const v = 'x'; await import(v);", []), ['synthetic.mjs has an import( whose argument is not a string literal']);
  assert.deepEqual(boundaryProblems('synthetic.mjs', "await import('node:fs'); await import('./answers.mjs');", ['answers.mjs']), []);
  assert.deepEqual(boundaryProblems('synthetic.mjs', "import a from '../ci/lib.mjs';", ['answers.mjs']), ['synthetic.mjs imports ../ci/lib.mjs']);
  assert.deepEqual(boundaryProblems('synthetic.mjs', "import a from './nothere.mjs';", ['answers.mjs']), ['synthetic.mjs imports ./nothere.mjs']);
});
