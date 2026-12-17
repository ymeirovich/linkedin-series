// @ts-check
// Purpose: enforce the engine boundary named in config/engine-boundary.json: every tool file has one class, imports obey the class
//          rules, and the LinkedIn assumptions the engine already holds are a ratchet (a new one fails, a silent removal fails).
// Usage: node --test tools/ci/test/engine-boundary.test.mjs
// Output: node:test results; the two ratchet failures of the proof test are printed as they read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { builtinModules } from 'node:module';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(fileURLToPath(import.meta.url), '..', '..', '..', '..');
const CONFIG_PATH = 'config/engine-boundary.json';
const CLASSES = ['engine', 'shared_check', 'pack'];

/** @typedef {{id: string, kind: 'term'|'import', file: string, term: string, count: number, what: string, since: string, removed_by: string}} Coupling */
/** @typedef {{schema_version: number, classes: Record<string, string[]>, allowed_imports: Record<string, string[]>, terms: string[], known_couplings: Coupling[]}} Config */

/** @param {string} root @returns {Config} */
const loadConfig = root => JSON.parse(readFileSync(join(root, CONFIG_PATH), 'utf8'));

/** Every .mjs under tools/ outside test/ and fixtures/, repo-relative, sorted. @param {string} root @returns {string[]} */
function toolFiles(root) {
  /** @type {string[]} */
  const out = [];
  /** @param {string} rel */
  const walk = rel => {
    for (const name of readdirSync(join(root, rel)).sort()) {
      const r = posix.join(rel, name);
      if (statSync(join(root, r)).isDirectory()) { if (name !== 'test' && name !== 'fixtures') walk(r); }
      else if (name.endsWith('.mjs')) out.push(r);
    }
  };
  walk('tools');
  return out;
}

/** @param {Config} cfg @returns {Map<string, string[]>} file -> the classes it is listed in */
function classesOf(cfg) {
  /** @type {Map<string, string[]>} */
  const m = new Map();
  for (const c of CLASSES) for (const f of cfg.classes[c] || []) m.set(f, [...(m.get(f) || []), c]);
  return m;
}

/** Import specifiers of a file: static (including multi-line and re-exports) and literal dynamic. Comments are dropped first. @param {string} text @returns {string[]} */
export function importsOf(text) {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  /** @type {string[]} */
  const found = [];
  const patterns = [
    /^\s*import\s+(?:[\w*{}\s,$]+?\s+from\s+)?['"]([^'"]+)['"]/gm,
    /^\s*export\s+[\w*{}\s,$]+?\s+from\s+['"]([^'"]+)['"]/gm,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) for (const m of code.matchAll(re)) found.push(m[1]);
  return found;
}

/** Which allowed_imports token a specifier is, or its class when it is a repo file. @param {string} file @param {string} spec @param {Map<string,string[]>} classes @returns {{key: string, label: string}} */
function describeImport(file, spec, classes) {
  if (spec.startsWith('node:') || builtinModules.includes(spec)) return { key: 'node:*', label: spec };
  if (spec.startsWith('.')) {
    const target = posix.normalize(posix.join(posix.dirname(file), spec));
    const cls = classes.get(target);
    return { key: cls ? cls[0] : 'outside', label: target };
  }
  return { key: spec, label: spec };
}

/** @param {string[]} allowed @param {string} key */
const permits = (allowed, key) => allowed.includes('*') || allowed.includes(key);

/** (b) Import problems for the given files, minus the imports listed as `import` couplings. @param {string} root @param {Config} cfg @param {string[]} files @returns {string[]} */
export function importProblems(root, cfg, files) {
  const classes = classesOf(cfg);
  const listed = new Set(cfg.known_couplings.filter(c => c.kind === 'import').map(c => `${c.file}\0${c.term}`));
  /** @type {string[]} */
  const problems = [];
  for (const file of files) {
    const cls = (classes.get(file) || [])[0];
    if (!cls) continue;
    const allowed = cfg.allowed_imports[cls] || [];
    for (const spec of importsOf(readFileSync(join(root, file), 'utf8'))) {
      const { key, label } = describeImport(file, spec, classes);
      if (permits(allowed, key) || listed.has(`${file}\0${label}`)) continue;
      problems.push(`wrong-way import in ${file} (${cls}): '${label}' is ${key}; ${cls} may import ${allowed.join(', ')} — list it as an import coupling with a card, or keep it out of the engine`);
    }
  }
  return problems;
}

/** Case-insensitive, non-overlapping occurrences of a term. @param {string} text @param {string} term */
const countOf = (text, term) => text.toLowerCase().split(term.toLowerCase()).length - 1;

/** (c) Term-count problems for the engine and shared_check files among `files`. @param {string} root @param {Config} cfg @param {string[]} files @returns {string[]} */
export function termProblems(root, cfg, files) {
  const classes = classesOf(cfg);
  /** @type {string[]} */
  const problems = [];
  for (const file of files) {
    const cls = (classes.get(file) || [])[0];
    if (cls !== 'engine' && cls !== 'shared_check') continue;
    const text = readFileSync(join(root, file), 'utf8');
    for (const term of cfg.terms) {
      const found = countOf(text, term);
      const coupling = cfg.known_couplings.find(c => c.kind === 'term' && c.file === file && c.term === term);
      const expected = coupling ? coupling.count : 0;
      if (found > expected) problems.push(`new LinkedIn assumption in ${file}: '${term}' — add it to known_couplings with a card, or keep it out of the engine`);
      else if (found < expected && coupling) problems.push(`coupling ${coupling.id} shrank: update or remove it in config/engine-boundary.json`);
    }
  }
  return problems;
}

const cfg = loadConfig(REPO);
const files = toolFiles(REPO);

test('(a) every tool file is in exactly one class and every listed path exists', () => {
  const classes = classesOf(cfg);
  for (const f of files) assert.equal((classes.get(f) || []).length, 1, `${f} must be in exactly one class (found ${(classes.get(f) || []).length})`);
  for (const [f, cls] of classes) {
    assert.equal(cls.length, 1, `${f} is listed in more than one class: ${cls.join(', ')}`);
    assert.ok(existsSync(join(REPO, f)), `${f} is listed in ${cls[0]} but does not exist`);
    assert.ok(files.includes(f), `${f} is listed but is not a tool file (under tools/, not in test/ or fixtures/)`);
  }
  for (const c of CLASSES) {
    const list = cfg.classes[c];
    assert.deepEqual([...list], [...list].sort(), `classes.${c} must be sorted`);
  }
});

test('(b) imports obey allowed_imports for each class, except listed import couplings', () => {
  assert.deepEqual(importProblems(REPO, cfg, files), []);
});

test('(b) importsOf reads multi-line, re-export and literal dynamic imports and ignores comments and computed imports', () => {
  const src = [
    "import { a } from 'node:fs';",
    'import {',
    '  b,',
    "} from './lib.mjs';",
    "import YAML from 'yaml';",
    "export { c } from './other.mjs';",
    "const m = await import('./dyn.mjs');",
    "const k = await import(pathToFileURL(join(dir, `${x}.mjs`)).href);",
    "/** @type {import('../typed.mjs').T} */",
    "// import './commented.mjs';",
    "const u = 'https://example.com/'; // import('./trailing.mjs')",
  ].join('\n');
  assert.deepEqual(importsOf(src).sort(), ['./dyn.mjs', './lib.mjs', './other.mjs', 'node:fs', 'yaml']);
});

test('(c) engine and shared_check files hold exactly the LinkedIn terms the list names', () => {
  assert.deepEqual(termProblems(REPO, cfg, files), []);
});

test('(c) every term in "terms" matches at least one coupling, and every term coupling uses a listed term', () => {
  for (const t of cfg.terms) assert.ok(cfg.known_couplings.some(c => c.kind === 'term' && c.term === t), `term '${t}' matches no coupling`);
  for (const c of cfg.known_couplings.filter(k => k.kind === 'term')) assert.ok(cfg.terms.includes(c.term), `${c.id} uses '${c.term}', which is not in terms`);
  for (const c of cfg.known_couplings) {
    const cls = (classesOf(cfg).get(c.file) || [])[0];
    assert.ok(cls === 'engine' || cls === 'shared_check', `${c.id}: ${c.file} is ${cls || 'unlisted'}; couplings belong to engine or shared_check files`);
  }
});

test('(d) the ratchet bites: a new term and a wrong-way import each fail, in a temp copy', () => {
  const root = mkdtempSync(join(tmpdir(), 'engine-boundary-'));
  const engineFile = 'tools/ci/lib.mjs';
  mkdirSync(join(root, dirname(engineFile)), { recursive: true });
  mkdirSync(join(root, 'config'), { recursive: true });
  cpSync(join(REPO, CONFIG_PATH), join(root, CONFIG_PATH));
  cpSync(join(REPO, engineFile), join(root, engineFile));
  const tmpCfg = loadConfig(root);
  const original = readFileSync(join(root, engineFile), 'utf8');

  // The unchanged copy is clean on both checks.
  assert.deepEqual(termProblems(root, tmpCfg, [engineFile]), []);
  assert.deepEqual(importProblems(root, tmpCfg, [engineFile]), []);

  // One more 'linkedin' in the engine file: (c) fails with the new-assumption message.
  writeFileSync(join(root, engineFile), original + '\n// linkedin\n');
  const termFail = termProblems(root, tmpCfg, [engineFile]);
  console.log(`ratchet failure 1 (term): ${termFail.join(' | ')}`);
  assert.deepEqual(termFail, [`new LinkedIn assumption in ${engineFile}: 'linkedin' — add it to known_couplings with a card, or keep it out of the engine`]);

  // One fewer occurrence than the list says: (c) fails with the shrank message.
  writeFileSync(join(root, engineFile), original);
  const c3 = tmpCfg.known_couplings.find(c => c.file === engineFile && c.term === 'linkedin');
  assert.ok(c3);
  c3.count += 1;
  const shrank = termProblems(root, tmpCfg, [engineFile]);
  console.log(`ratchet failure (shrank): ${shrank.join(' | ')}`);
  assert.deepEqual(shrank, [`coupling ${c3.id} shrank: update or remove it in config/engine-boundary.json`]);

  // An engine file importing a pack file: (b) fails.
  const packFile = tmpCfg.classes.pack[0];
  const rel = posix.relative(posix.dirname(engineFile), packFile);
  writeFileSync(join(root, engineFile), `import '${rel.startsWith('.') ? rel : './' + rel}';\n` + original);
  const importFail = importProblems(root, tmpCfg, [engineFile]);
  console.log(`ratchet failure 2 (import): ${importFail.join(' | ')}`);
  assert.equal(importFail.length, 1);
  assert.match(importFail[0], new RegExp(`wrong-way import in ${engineFile} \\(engine\\): '${packFile.replace(/[.]/g, '\\.')}' is pack`));
});

test('(e) coupling ids are unique and each has removed_by, since and a known kind', () => {
  const ids = cfg.known_couplings.map(c => c.id);
  assert.equal(new Set(ids).size, ids.length, 'coupling ids must be unique');
  for (const c of cfg.known_couplings) {
    assert.ok(typeof c.removed_by === 'string' && c.removed_by.length > 0, `${c.id}: removed_by must be set`);
    assert.ok(typeof c.since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.since), `${c.id}: since must be a date`);
    assert.ok(c.kind === 'term' || c.kind === 'import', `${c.id}: kind must be term or import`);
    assert.ok(Number.isInteger(c.count) && c.count > 0, `${c.id}: count must be a positive integer`);
  }
});

test('the config shape: schema_version 1, three classes, the allowed_imports of the ruling', () => {
  assert.equal(cfg.schema_version, 1);
  assert.deepEqual(Object.keys(cfg.classes), CLASSES);
  assert.deepEqual(cfg.allowed_imports, { engine: ['node:*', 'yaml', 'engine'], shared_check: ['node:*', 'yaml', 'engine', 'shared_check'], pack: ['*'] });
  assert.ok(Array.isArray(cfg.terms) && cfg.terms.length > 0);
});
