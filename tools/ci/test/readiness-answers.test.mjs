// @ts-check
// Purpose: tests for the readiness interview commands: next, frontier, init, answer, waive, private folders, regen, coverage (tools/readiness/).
// Usage: node --test tools/ci/test/
// Output: node:test results. Every test runs in a temp root with synthetic files; nothing reads the repo's private/ folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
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

// ── (c) init, answer, waive ──
const HAND = `# keep this header
pack: demo-pack   # trailing comment
modules: []
answers:
  # first answer, written by hand
  purpose:
    value: Teach admins one new feature each week in a short post
    said_on: 2026-12-10

waivers: {}
`;

test('(c) init creates the file, then refuses to overwrite it', () => {
  const root = tempRoot();
  const first = cli(root, ['init', '--pack', 'demo-pack']);
  assert.equal(first.code, 0);
  const doc = YAML.parse(readAnswers(root));
  assert.deepEqual([doc.pack, doc.modules, doc.answers, doc.waivers], ['demo-pack', [], {}, {}]);
  const before = readAnswers(root);
  const again = cli(root, ['init', '--pack', 'other']);
  assert.equal(again.code, 1);
  assert.equal(readAnswers(root), before);
  assert.equal(cli(tempRoot(), ['init']).code, 2);
  const bad = tempRoot();
  assert.equal(cli(bad, ['init', '--pack', 'x', '--modules', 'nope']).code, 2);
  assert.ok(!existsSync(join(bad, 'pack.answers.yaml')));
  assert.deepEqual(readdirSync(bad).filter(n => n.startsWith('.readiness')), []);
});

test('(c) answer writes value, said_on, words and source and keeps the rest of the file byte for byte', () => {
  const root = tempRoot();
  writeAnswers(root, HAND);
  const r = cli(root, ['answer', 'audience', '--value', 'IT admins at mid-size companies', '--words', 'said in the kickoff', '--source', 'chat 2026-12-17']);
  assert.equal(r.code, 0);
  assert.match(r.out, /STATUS audience ok/);
  const added = ['  audience:', '    value: IT admins at mid-size companies', '    said_on: 2026-12-17', '    words: said in the kickoff', '    source: chat 2026-12-17'].join('\n');
  assert.equal(readAnswers(root), HAND.replace('\nwaivers: {}', `${added}\n\nwaivers: {}`));
  const parsed = YAML.parse(readAnswers(root));
  assert.deepEqual(parsed.answers.audience, { value: 'IT admins at mid-size companies', said_on: TODAY, words: 'said in the kickoff', source: 'chat 2026-12-17' });
  assert.equal(cli(root, ['answer', 'run.budget', '--value', '{"per_run_tokens": 500000, "calls_per_run": 30}', '--said-on', '2026-12-01']).code, 0);
  assert.equal(YAML.parse(readAnswers(root)).answers['run.budget'].said_on, '2026-12-01');
});

test('(c) answer replaces an earlier answer in place, and adds the answers section when the file has none', () => {
  const root = tempRoot();
  const twoGates = `pack: p\nanswers:\n  purpose:\n    value: Teach admins one new feature each week in a short post\n    said_on: 2026-12-10\n  # tail comment\n  never_appear:\n    value: [a, b]\n    said_on: 2026-12-10\nwaivers: {}\n`;
  writeAnswers(root, twoGates);
  assert.equal(cli(root, ['answer', 'purpose', '--value', 'Show admins one feature a week, with a clip, in a post']).code, 0);
  const after = readAnswers(root);
  assert.equal(after, twoGates.replace('Teach admins one new feature each week in a short post', 'Show admins one feature a week, with a clip, in a post').replace('said_on: 2026-12-10\n  # tail', 'said_on: 2026-12-17\n  # tail'));
  writeAnswers(root, 'pack: p\n# nothing else\n');
  assert.equal(cli(root, ['answer', 'audience', '--value', 'IT admins at mid-size companies']).code, 0);
  assert.equal(readAnswers(root), 'pack: p\n# nothing else\nanswers:\n  audience:\n    value: IT admins at mid-size companies\n    said_on: 2026-12-17\n');
  assert.equal(cli(root, ['waive', 'sources', '--reason', 'later', '--review-by', '2027-01-01']).code, 0);
  assert.deepEqual(YAML.parse(readAnswers(root)).waivers, { sources: { reason: 'later', review_by: '2027-01-01' } });
});

test('(c) a failing value exits 1, prints the problem and hint, and leaves the file byte-identical', () => {
  const root = tempRoot();
  writeAnswers(root, HAND);
  const r = cli(root, ['answer', 'audience', '--value', 'x']);
  assert.equal(r.code, 1);
  assert.match(r.out, /ANSWER REFUSED audience: needs a text of at least 3 words\nHINT Name the reader or viewer/);
  assert.equal(readAnswers(root), HAND);
  assert.equal(cli(root, ['answer', 'audience', '--value', 'null']).code, 1);
  assert.equal(cli(root, ['answer', 'sources', '--value', '[{kind: notes, path: missing.txt}]']).code, 1);
  assert.equal(readAnswers(root), HAND);
});

test('(c) answer shows a consistent check waiting, then passing once the slot it waits for is ok', () => {
  const root = tempRoot();
  cli(root, ['init', '--pack', 'demo-pack']);
  const home = '[{criterion: approved, home: {kind: human, ref: final review}}]';
  const first = cli(root, ['answer', 'done.criteria', '--value', home]);
  assert.equal(first.code, 0);
  assert.match(first.out, /STATUS done.criteria waiting: waits for human.gates/);
  assert.equal(cli(root, ['answer', 'human.gates', '--value', '[{name: final review, who: the editor}]']).code, 0);
  assert.match(cli(root, ['next']).out, /^NEXT purpose/);
  const again = cli(root, ['answer', 'done.criteria', '--value', home]);
  assert.match(again.out, /STATUS done.criteria ok/);
});

test('(c) waive writes reason and review_by; it refuses a past date, an empty reason, an answered slot, an unknown slot', () => {
  const root = tempRoot();
  writeAnswers(root, HAND);
  const ok = cli(root, ['waive', 'audience', '--reason', 'not known yet', '--review-by', '2027-03-31']);
  assert.equal(ok.code, 0);
  assert.match(ok.out, /STATUS audience waived/);
  assert.deepEqual(YAML.parse(readAnswers(root)).waivers.audience, { reason: 'not known yet', review_by: '2027-03-31' });
  assert.ok(readAnswers(root).startsWith('# keep this header\npack: demo-pack   # trailing comment\n'));
  const before = readAnswers(root);
  assert.equal(cli(root, ['waive', 'sources', '--reason', 'x', '--review-by', '2026-12-16']).code, 1);
  assert.equal(cli(root, ['waive', 'sources', '--reason', '  ', '--review-by', '2027-03-31']).code, 1);
  assert.equal(cli(root, ['waive', 'purpose', '--reason', 'x', '--review-by', '2027-03-31']).code, 1);
  assert.equal(cli(root, ['waive', 'sources', '--reason', 'x', '--review-by', 'soon']).code, 1);
  assert.equal(cli(root, ['waive', 'nope', '--reason', 'x', '--review-by', '2027-03-31']).code, 2);
  assert.equal(readAnswers(root), before);
  assert.equal(cli(root, ['waive', 'sources', '--reason', 'today is fine', '--review-by', TODAY]).code, 0);
});

test('(c) answer refuses a slot that has a waiver, and an unknown slot exits 2', () => {
  const root = tempRoot();
  writeAnswers(root, HAND);
  cli(root, ['waive', 'audience', '--reason', 'later', '--review-by', '2027-03-31']);
  const before = readAnswers(root);
  const r = cli(root, ['answer', 'audience', '--value', 'IT admins at mid-size companies']);
  assert.equal(r.code, 1);
  assert.match(r.out, /has a waiver: remove it first/);
  assert.equal(cli(root, ['answer', 'nope', '--value', '1']).code, 2);
  assert.equal(readAnswers(root), before);
  assert.equal(cli(tempRoot(), ['answer', 'purpose', '--value', 'x']).code, 2);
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
  const outputs = [cli(root, [join(root, 'pack.answers.yaml'), '--report', reportPath]), cli(root, ['next']), cli(root, ['frontier', '--json']), cli(root, ['regen', '--check']), cli(root, ['coverage']),
    cli(root, ['answer', 'never_appear', '--value', '[{private_ref: private/list.json, key: items}]'])];
  for (const o of outputs) assert.doesNotMatch(o.all, new RegExp(SENTINEL));
  assert.ok(existsSync(reportPath));
  assert.doesNotMatch(readFileSync(reportPath, 'utf8'), new RegExp(SENTINEL));
  assert.doesNotMatch(readAnswers(root), new RegExp(SENTINEL));
  assert.equal(outputs[5].code, 0);
});

// ── (e) regen ──
const SITE_MODULE = `schema_version: 1
slots:
  - id: site.url
    ask: What is the site URL?
    level: should
    validate:
      - text: {min_words: 1}
    reject_hint: Give the URL.
    writes: {file: config/site.json, key: substack.url}
    depends_on: []
  - id: site.tags
    ask: Which tags?
    level: should
    validate:
      - list: {}
    reject_hint: List the tags.
    writes: {file: config/site.json, key: tags}
    depends_on: []
`;
const SITE_JSON = { note: 'keep', substack: { url: 'https://a.example', name: 'A' }, tags: ['x'], other: { k: 1 } };
const siteRoot = (/** @type {Record<string, string>} */ more = {}) => tempRoot({ 'config/readiness/modules/site.yaml': SITE_MODULE, 'config/site.json': `${JSON.stringify(SITE_JSON, null, 2)}\n`, ...more });
const siteDoc = (/** @type {any} */ url, /** @type {any} */ tags) => ({ pack: 'p', modules: ['site'], answers: { ...(url === undefined ? {} : { 'site.url': a(url) }), ...(tags === undefined ? {} : { 'site.tags': a(tags) }) }, waivers: {} });

test('(e) regen --check: no difference exits 0; a changed answer lists DIFF and exits 1', () => {
  const root = siteRoot();
  writeAnswers(root, siteDoc('https://a.example', ['x']));
  const same = cli(root, ['regen', '--check']);
  assert.equal(same.code, 0);
  assert.match(same.out, /^REGEN check: 0 differences, same 2, skipped 0/m);
  writeAnswers(root, siteDoc('https://b.example', ['x']));
  const diff = cli(root, ['regen', '--check']);
  assert.equal(diff.code, 1);
  assert.match(diff.out, /^DIFF site\.url config\/site\.json substack\.url$/m);
  assert.match(diff.out, /1 difference, same 1/);
  assert.equal(cli(root, ['regen']).code, 2);
  assert.equal(cli(root, ['regen', '--check', '--write']).code, 2);
  assert.equal(cli(tempRoot(), ['regen', '--check']).code, 2);
});

test('(e) regen skips waived, missing and failing slots and counts them', () => {
  const root = siteRoot();
  writeAnswers(root, { ...siteDoc('https://b.example'), waivers: { 'site.tags': { reason: 'later', review_by: '2027-03-31' } } });
  const r = cli(root, ['regen', '--check']);
  assert.match(r.out, /1 difference, same 0, skipped 1 \(waived 1, missing 0, failing 0\)/);
  writeAnswers(root, siteDoc('', 'not a list'));
  assert.match(cli(root, ['regen', '--check']).out, /skipped 2 \(waived 0, missing 0, failing 2\)/);
  writeAnswers(root, siteDoc());
  assert.match(cli(root, ['regen', '--check']).out, /skipped 2 \(waived 0, missing 2, failing 0\)/);
});

test('(e) regen --write sets only the changed key, keeps every other key and its order, 2-space JSON', () => {
  const other = '{\n\t"tab": 1\n}\n';
  const root = siteRoot({ 'config/other.json': other });
  writeAnswers(root, siteDoc('https://b.example', ['x', 'y']));
  const r = cli(root, ['regen', '--write']);
  assert.equal(r.code, 0);
  assert.match(r.out, /REGEN write: set 2 keys in 1 file, unchanged 0/);
  const expected = structuredClone(SITE_JSON);
  expected.substack.url = 'https://b.example';
  expected.tags = ['x', 'y'];
  const text = readFileSync(join(root, 'config/site.json'), 'utf8');
  assert.equal(text, `${JSON.stringify(expected, null, 2)}\n`);
  assert.deepEqual(Object.keys(JSON.parse(text)), ['note', 'substack', 'tags', 'other']);
  assert.equal(readFileSync(join(root, 'config/other.json'), 'utf8'), other);
  assert.equal(cli(root, ['regen', '--check']).code, 0);
});

test('(e) regen --write creates a missing key path and leaves a file with no difference untouched', () => {
  const root = siteRoot();
  writeAnswers(root, siteDoc('https://a.example', ['x']));
  const before = readFileSync(join(root, 'config/site.json'), 'utf8');
  writeFileSync(join(root, 'config/site.json'), before.replace(/\n$/, '').replace(/ {2}/g, '   '));
  const spaced = readFileSync(join(root, 'config/site.json'), 'utf8');
  assert.equal(cli(root, ['regen', '--write']).code, 0);
  assert.equal(readFileSync(join(root, 'config/site.json'), 'utf8'), spaced);
  writeFileSync(join(root, 'config/site.json'), JSON.stringify({ note: 'n' }));
  assert.equal(cli(root, ['regen', '--write']).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'config/site.json'), 'utf8')), { note: 'n', substack: { url: 'https://a.example' }, tags: ['x'] });
});

test('(e) a slot that writes into a private root is a slot-file problem (exit 2)', () => {
  const root = siteRoot({ 'config/readiness/pack.json': PACK_JSON, 'config/readiness/modules/site.yaml': SITE_MODULE.replace('config/site.json, key: tags', 'private/site.json, key: tags') });
  writeAnswers(root, siteDoc('https://a.example', ['x']));
  for (const args of [['regen', '--check'], ['next'], ['coverage']]) {
    const r = cli(root, args);
    assert.equal(r.code, 2, args[0]);
    assert.match(r.all, /writes.file is under a private root/);
  }
  const escape = siteRoot({ 'config/readiness/modules/site.yaml': SITE_MODULE.replace('config/site.json, key: tags', '../outside.json, key: tags') });
  writeAnswers(escape, siteDoc('https://a.example', ['x']));
  assert.match(cli(escape, ['regen', '--check']).all, /writes.file must be a path inside the pack root/);
});

// ── (f) coverage ──
const COVER_PACK = JSON.stringify({ note: 'synthetic', private_roots: [], config_files: ['config/site.json', 'config/formats/*.json'] });
const coverRoot = () => siteRoot({
  'config/readiness/pack.json': COVER_PACK,
  'config/readiness/modules/site.yaml': SITE_MODULE.replace('key: substack.url', 'key: substack'),
  'config/formats/b.json': '{"x": 1, "note": "skip me"}',
  'config/formats/a.json': '{"x": 1, "y": {"z": [1, 2]}}',
  'config/formats/readme.txt': 'not json',
});

test('(f) coverage lists uncovered leaf keys in file then key order; an ancestor covers its subtree; note is skipped', () => {
  const root = coverRoot();
  const r = cli(root, ['coverage']);
  assert.equal(r.code, 0);
  assert.deepEqual(r.out.trim().split('\n'), [
    'UNCOVERED config/site.json substack.url',
    'UNCOVERED config/site.json substack.name',
    'UNCOVERED config/site.json tags',
    'UNCOVERED config/site.json other.k',
    'UNCOVERED config/formats/a.json x',
    'UNCOVERED config/formats/a.json y.z',
    'UNCOVERED config/formats/b.json x',
    'COVERAGE 7 of 7 config keys not written by any slot, in 3 files',
  ]);
});

test('(f) coverage counts a module slot only when the answers file names the module; --strict exits 1 while anything is uncovered', () => {
  const root = coverRoot();
  writeAnswers(root, siteDoc());
  const r = cli(root, ['coverage']);
  assert.equal(r.code, 0);
  assert.doesNotMatch(r.out, /substack/);
  assert.doesNotMatch(r.out, /site\.json tags/);
  assert.match(r.out, /COVERAGE 4 of 7/);
  assert.equal(cli(root, ['coverage', '--strict']).code, 1);
  assert.equal(cli(root, ['coverage', join(root, 'pack.answers.yaml')]).code, 0);
  const none = tempRoot();
  const empty = cli(none, ['coverage', '--strict']);
  assert.equal(empty.code, 0);
  assert.match(empty.out, /COVERAGE 0 of 0 config keys/);
  assert.equal(cli(root, ['coverage', join(root, 'missing.yaml')]).code, 2);
});

// ── (g) config only ──
test('(g) a new module slot with writes takes part in regen and coverage with no code change', () => {
  const root = siteRoot({ 'config/readiness/pack.json': COVER_PACK });
  writeAnswers(root, siteDoc('https://b.example', ['x']));
  assert.match(cli(root, ['coverage']).out, /UNCOVERED config\/site.json other.k/);
  assert.equal(cli(root, ['regen', '--check']).code, 1);
  // a new slot, added as config only, for the key nothing wrote
  writeFileSync(join(root, 'config/readiness/modules/site.yaml'), `${SITE_MODULE}  - id: site.other
    ask: Which other settings?
    level: should
    validate:
      - object: {fields: [k]}
    reject_hint: Give k.
    writes: {file: config/site.json, key: other}
    depends_on: []
`);
  writeAnswers(root, { ...siteDoc('https://b.example', ['x']), answers: { ...siteDoc('https://b.example', ['x']).answers, 'site.other': a({ k: 2 }) } });
  const cov = cli(root, ['coverage']);
  assert.doesNotMatch(cov.out, /other\.k/);
  const diff = cli(root, ['regen', '--check']);
  assert.match(diff.out, /^DIFF site\.other config\/site\.json other$/m);
  assert.equal(cli(root, ['regen', '--write']).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'config/site.json'), 'utf8')).other, { k: 2 });
  assert.equal(cli(root, ['regen', '--check']).code, 0);
});

// ── (h) import boundary ──
test('(h) both files in tools/readiness/ import only node built-ins and yaml', () => {
  const dir = join(REPO, 'tools/readiness');
  const files = readdirSync(dir).filter(n => n.endsWith('.mjs'));
  assert.deepEqual(files.sort(), ['answers.mjs', 'readiness.mjs']);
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

// ══════════════ SER-R2b ══════════════
// ── (c) not asked ──
const NOT_ASKED_PACK = (/** @type {any[]} */ na) => JSON.stringify({ note: 'synthetic', private_roots: [], config_files: ['config/site.json', 'config/formats/*.json'], not_asked: na });
test('(c) coverage lists each NOT ASKED entry with its reason, counts the keys it covers, and --strict fails only on uncovered keys', () => {
  const root = siteRoot({
    'config/formats/a.json': '{"format": "a", "x": 1}',
    'config/readiness/pack.json': NOT_ASKED_PACK([
      { file: 'config/formats/*.json', key: 'format', reason: 'equals the file name' },
      { file: 'config/site.json', key: 'other', reason: 'module setting' },
    ]),
  });
  writeAnswers(root, siteDoc('https://a.example', ['x']));
  const r = cli(root, ['coverage']);
  assert.equal(r.code, 0);
  assert.deepEqual(r.out.trim().split('\n'), [
    'NOT ASKED config/formats/*.json format: equals the file name',
    'NOT ASKED config/site.json other: module setting',
    'UNCOVERED config/site.json substack.name',
    'UNCOVERED config/formats/a.json x',
    'COVERAGE 2 of 6 config keys not written by any slot, in 2 files; 2 listed as not asked',
  ]);
  assert.equal(cli(root, ['coverage', '--strict']).code, 1);
  // a whole file listed (no key) covers all of its keys
  writeFileSync(join(root, 'config/readiness/pack.json'), NOT_ASKED_PACK([{ file: 'config/formats/a.json', reason: 'whole file' }, { file: 'config/site.json', key: 'other', reason: 'r' }, { file: 'config/site.json', key: 'substack.name', reason: 'r' }]));
  const strict = cli(root, ['coverage', '--strict']);
  assert.equal(strict.code, 0);
  assert.match(strict.out, /NOT ASKED config\/formats\/a\.json: whole file/);
  assert.match(strict.out, /COVERAGE 0 of 6 .*; 4 listed as not asked/);
});

test('(c) a key both written by a slot and listed as not asked exits 2; a bad not_asked entry exits 2', () => {
  const root = siteRoot({ 'config/readiness/pack.json': NOT_ASKED_PACK([{ file: 'config/site.json', key: 'substack', reason: 'oops' }]) });
  writeAnswers(root, siteDoc('https://a.example', ['x']));
  const r = cli(root, ['coverage']);
  assert.equal(r.code, 2);
  assert.match(r.err, /config\/site\.json substack\.url: written by slot site\.url and listed as not asked/);
  for (const bad of [[{ file: 'config/site.json', key: 'other' }], [{ file: 'config/site.json', key: 'other', reason: ' ' }], [{ file: '../x.json', reason: 'r' }], [{ file: 'config/*/x.json', reason: 'r' }], 'nope']) {
    writeFileSync(join(root, 'config/readiness/pack.json'), NOT_ASKED_PACK(bad));
    assert.equal(cli(root, ['coverage']).code, 2, JSON.stringify(bad));
  }
});

// ── (d) waivers others depend on ──
const WAIVE_GATES = ['waive', 'human.gates', '--reason', 'not decided yet', '--review-by', '2027-03-31'];
test('(d) card 1: waiving human.gates is refused naming done.criteria; allowed once done.criteria is waived', () => {
  const root = tempRoot();
  writeAnswers(root, edited(fullDoc(), d => { delete d.answers['human.gates']; delete d.answers['done.criteria']; }));
  const refused = cli(root, WAIVE_GATES);
  assert.equal(refused.code, 1);
  assert.equal(refused.out.trim(), 'WAIVE REFUSED human.gates: done.criteria depend on it; answer it, or waive them first');
  assert.equal(YAML.parse(readAnswers(root)).waivers['human.gates'], undefined);
  assert.equal(cli(root, ['waive', 'done.criteria', '--reason', 'later', '--review-by', '2027-03-31']).code, 0);
  const ok = cli(root, WAIVE_GATES);
  assert.equal(ok.code, 0, ok.all);
  assert.match(ok.out, /STATUS human\.gates waived/);
});

test('(d) card 1: waiving a slot whose dependent is answered is refused; a slot nothing depends on is waived as before', () => {
  const root = tempRoot();
  writeAnswers(root, edited(fullDoc(), d => { delete d.answers['unit.of_work']; delete d.answers['human.gates']; delete d.answers['done.criteria']; delete d.answers['publish.destination']; }));
  const r = cli(root, ['waive', 'unit.of_work', '--reason', 'x', '--review-by', '2027-03-31']);
  assert.equal(r.code, 1);
  assert.match(r.out, /WAIVE REFUSED unit\.of_work: publish\.destination depend on it/);
  assert.equal(cli(root, ['waive', 'purpose', '--reason', 'x', '--review-by', '2027-03-31']).code, 1, 'an answered slot is still refused');
  assert.equal(cli(root, ['waive', 'success.measure', '--reason', 'x', '--review-by', '2027-03-31']).code, 1);
});

test('(d) card 1: a hand-written waiver others depend on is a blocker on that slot, and next asks for it instead of ending at FAIL', () => {
  const root = tempRoot();
  writeAnswers(root, edited(fullDoc(), d => { delete d.answers['human.gates']; d.waivers['human.gates'] = { reason: 'by hand', review_by: '2027-03-31' }; }));
  const r = cli(root, []);
  assert.equal(r.code, 1);
  assert.match(r.out, /\| human\.gates \| must \| present \| done\.criteria depend on it; answer it, or waive them first \|/);
  const next = cli(root, ['next']);
  assert.equal(next.code, 1);
  assert.match(next.out, /^NEXT human\.gates \(must\)/);
  assert.doesNotMatch(next.out, /NEXT none/);
  // waiving the dependents too makes it stand
  const both = edited(fullDoc(), d => {
    for (const k of ['human.gates', 'done.criteria']) { delete d.answers[k]; d.waivers[k] = { reason: 'both', review_by: '2027-03-31' }; }
  });
  writeAnswers(root, both);
  assert.match(cli(root, []).out, /^READINESS PASS must 7\/9 should 1\/1 waived 2 blockers 0/m);
});

// ── (f) import boundary, as shipped ──
test('(f) readiness.mjs loads answers.mjs with a static import; no file in tools/readiness/ uses a computed import( (the synthetic proof is in test (j))', () => {
  const src = readFileSync(join(REPO, 'tools/readiness/readiness.mjs'), 'utf8');
  assert.match(src, /^import \{ runCommand \} from '\.\/answers\.mjs';$/m);
  for (const f of readdirSync(join(REPO, 'tools/readiness')).filter(n => n.endsWith('.mjs'))) {
    const text = readFileSync(join(REPO, 'tools/readiness', f), 'utf8');
    assert.doesNotMatch(text, /\bimport\s*\(/, `${f} has an import(`);
  }
  assert.doesNotMatch(readFileSync(join(REPO, 'tools/readiness/answers.mjs'), 'utf8'), /readiness\.mjs'/);
});

// ── LinkedIn's shipped answers, in a temp root with copies of config/ and pack.answers.yaml and no private/ folder ──
/** @param {(root: string) => void} [edit] runs on the copy before it is used */
function shippedRoot(edit) {
  const root = mkdtempSync(join(tmpdir(), 'readiness-shipped-'));
  cpSync(join(REPO, 'config'), join(root, 'config'), { recursive: true });
  cpSync(join(REPO, 'pack.answers.yaml'), join(root, 'pack.answers.yaml'));
  assert.equal(existsSync(join(root, 'private')), false);
  if (edit) edit(root);
  return root;
}
const PRIVATE_PATHS = ['private/evidence/Evidence_Pack_2026-12.md', 'private/evidence/LinkedIn_Evidence_Pack.md', 'private/redaction.json'];

test('(a) the shipped answers PASS with 3 waivers, a "not checked here" note for each private path and none for public ones', () => {
  const root = shippedRoot();
  const r = cli(root, []);
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /^READINESS PASS must 19\/21 should 0\/1 waived 3 blockers 0$/m);
  const notes = r.out.split('\n').filter(l => l.startsWith('- '));
  assert.equal(notes.length, 3);
  for (const p of PRIVATE_PATHS) assert.equal(notes.filter(n => n.includes(`private, not checked here: ${p}`)).length, 1, p);
  assert.equal(notes.filter(n => !n.includes('not checked here')).length, 0);
  assert.deepEqual(Object.keys(YAML.parse(readAnswers(root)).waivers), ['purpose', 'audience', 'success.measure']);
  for (const [, e] of Object.entries(YAML.parse(readAnswers(root)).answers)) assert.ok(typeof /** @type {any} */ (e).source === 'string' && /** @type {any} */ (e).source.length > 0);
});

test('(b) regen --check on the shipped answers and config finds no difference; a changed answer is a DIFF', () => {
  const root = shippedRoot();
  const same = cli(root, ['regen', '--check']);
  assert.equal(same.code, 0);
  assert.equal(same.out.trim(), 'REGEN check: 0 differences, same 12, skipped 0 (waived 0, missing 0, failing 0)');
  assert.equal(cli(root, ['answer', 'series.cadence', '--value', 'monthly', '--said-on', TODAY]).code, 0);
  const diff = cli(root, ['regen', '--check']);
  assert.equal(diff.code, 1);
  assert.match(diff.out, /^DIFF series\.cadence config\/series\.json cadence$/m);
  // regen --write brings the config to the answer, and the check is clean again
  assert.equal(cli(root, ['regen', '--write']).code, 0);
  assert.equal(JSON.parse(readFileSync(join(root, 'config/series.json'), 'utf8')).cadence, 'monthly');
  assert.equal(cli(root, ['regen', '--check']).code, 0);
});

test('(c) coverage --strict on the shipped answers exits 0 with the four NOT ASKED lines; a key both written and not asked exits 2', () => {
  const root = shippedRoot();
  const r = cli(root, ['coverage', '--strict']);
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(r.out.trim().split('\n').filter(l => l.startsWith('NOT ASKED ')), [
    "NOT ASKED config/metrics.json: results module settings (SER-M1a): metric definitions, not setup answers",
    "NOT ASKED config/analytics-exports.json: results module settings (SER-M1b): how LinkedIn's export file is read",
    'NOT ASKED config/artifact-kinds.json: checker settings (SER-T0d1): where each artifact file is found',
    'NOT ASKED config/formats/*.json format: equals the file name',
    'NOT ASKED config/series.json teaserParagraph: checker limits measured from the published posts (SER-T0f2a), not setup answers',
    'NOT ASKED config/series.json closingCard: length of the closing card (SER-T0h3): read by the card and by narrate, not a setup answer',
    'NOT ASKED config/lexicons/slop.yaml: word lists and protected names for tools/slop-lint.mjs (SER-T0f2b): banned, abstract, failure_markers, protected_names, pack_words, pack_structures are checker data, not setup answers',
  ]);
  assert.match(r.out, /^COVERAGE 0 of 68 config keys not written by any slot, in 6 files; 54 listed as not asked$/m);
  assert.doesNotMatch(r.out, /UNCOVERED/);
  const clash = shippedRoot(rt => {
    const f = join(rt, 'config/readiness/pack.json');
    const p = JSON.parse(readFileSync(f, 'utf8'));
    p.not_asked.push({ file: 'config/series.json', key: 'cadence', reason: 'clash' });
    writeFileSync(f, JSON.stringify(p));
  });
  const bad = cli(clash, ['coverage', '--strict']);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /config\/series\.json cadence: written by slot series\.cadence and listed as not asked/);
});

test('(e) the linkedin-series slots take part only when the answers name the module', () => {
  const root = shippedRoot();
  const doc = YAML.parse(readAnswers(root));
  assert.deepEqual(doc.modules, ['linkedin-series']);
  assert.equal(loadSlots(root, []).length, 10);
  assert.equal(loadSlots(root, ['linkedin-series']).length, 22);
  doc.modules = [];
  writeAnswers(root, doc);
  const gate = cli(root, []);
  assert.equal(gate.code, 1);
  assert.match(gate.out, /^READINESS FAIL must 7\/9 should 0\/1 waived 3 blockers 12$/m);
  assert.equal((gate.out.match(/no slot with this id/g) || []).length, 12);
  assert.match(cli(root, ['regen', '--check']).out, /same 0/);
  const cov = cli(root, ['coverage', '--strict']);
  assert.equal(cov.code, 1);
  assert.match(cov.out, /UNCOVERED config\/series\.json author/);
  assert.equal(cli(root, ['init', '--pack', 'x']).code, 1, 'an existing file is never overwritten');
});

/** A copy of the repo without .git, node_modules and private/ (as on GitHub), with node_modules linked, to run tools/ci/run.mjs in. */
function repoCopy() {
  const root = mkdtempSync(join(tmpdir(), 'readiness-ci-'));
  cpSync(REPO, root, { recursive: true, filter: src => !/\/(\.git|node_modules|private|reports)(\/|$)/.test(src.slice(REPO.length)) });
  symlinkSync(join(REPO, 'node_modules'), join(root, 'node_modules'));
  assert.equal(existsSync(join(root, 'private')), false);
  return root;
}
const runCi = (/** @type {string} */ root) => { const r = spawnSync(process.execPath, [join(root, 'tools/ci/run.mjs')], { encoding: 'utf8' }); return { code: r.status, all: r.stdout + r.stderr }; };

test('(c) CI without private/: passes on the shipped answers; fails with the CLI lines on a changed answer, a failing gate, or no answers file', () => {
  const root = repoCopy();
  const ok = runCi(root);
  assert.equal(ok.code, 0, ok.all);
  assert.doesNotMatch(ok.all, /readiness/);
  const before = readFileSync(join(root, 'reports/ci-report.md'), 'utf8');
  const file = join(root, 'pack.answers.yaml');
  const good = readFileSync(file, 'utf8');
  // a changed answer: regen --check names the DIFF
  assert.equal(cli(root, ['answer', 'series.cadence', '--value', 'monthly', '--said-on', TODAY]).code, 0);
  const diff = runCi(root);
  assert.equal(diff.code, 1);
  assert.match(diff.all, /readiness regen --check: exit 1\n\s+DIFF series\.cadence config\/series\.json cadence/);
  // a failing gate: the blocker's row is shown
  const doc = YAML.parse(good);
  delete doc.answers['run.budget'];
  writeFileSync(file, YAML.stringify(doc));
  const gate = runCi(root);
  assert.equal(gate.code, 1);
  assert.match(gate.all, /readiness gate: exit 1\n\s+READINESS FAIL[^\n]*\n\s+\| run\.budget \| must \| present \| not answered/);
  // no answers file
  unlinkSync(file);
  const none = runCi(root);
  assert.equal(none.code, 1);
  assert.match(none.all, /readiness: pack\.answers\.yaml not found/);
  // restored: the report is the one the passing run wrote
  writeFileSync(file, good);
  assert.equal(runCi(root).code, 0);
  assert.equal(readFileSync(join(root, 'reports/ci-report.md'), 'utf8'), before);
});
