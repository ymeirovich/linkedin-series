// @ts-check
// Purpose: the readiness commands that write or compare: init, answer, waive, unwaive (pack.answers.yaml), regen (config files from answers), coverage.
//          Imports node built-ins and yaml only; readiness.mjs passes the evaluator's helpers in (deps), so this file never imports readiness.mjs.
// Usage: called by tools/readiness/readiness.mjs <init|answer|waive|unwaive|regen|coverage> ... (see README §Readiness).
// Output: lines for the CLI to print and an exit code (0 done, 1 refused or differences found, 2 error by throwing). Never prints a value read from a private file.
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import YAML from 'yaml';

/** @typedef {{loadContext: Function, evaluateContext: Function, checkValue: Function, isRealDate: (s: any) => boolean, isObject: (v: any) => boolean}} Deps */
/** @typedef {{root: string, today: string, positional: string[], opts: Record<string, string>, flags: Set<string>}} Args */
/** @typedef {{code: number, out: string[]}} Result */

const ANSWERS = 'pack.answers.yaml';

/** @param {string} file @param {string} text write through a temp file so a crash never leaves half an answers file */
function writeText(file, text) {
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

/** Parse an answers file, keeping source ranges. @param {string} text @param {string} file */
function parseChecked(text, file) {
  const doc = YAML.parseDocument(text);
  if (doc.errors.length) throw new Error(`${file}: YAML does not parse (${doc.errors[0].message.split('\n')[0]})`);
  if (!YAML.isMap(doc.contents)) throw new Error(`${file}: needs a mapping with pack, modules, answers and waivers`);
  return doc;
}
/** @param {YAML.Node|null|undefined} n offsets of a parsed node */
const rangeOf = n => /** @type {number[]} */ (/** @type {any} */ (n).range);
/** End of a node's content: its range can run on over blank lines after it. @param {string} text @param {YAML.Node|null|undefined} n */
const contentEnd = (text, n) => { let e = rangeOf(n)[1]; while (e > 0 && /\s/.test(text[e - 1])) e--; return e; };

/**
 * Put `entry` under `section.id` (answers or waivers) by editing the file text in place: the Document API finds where the section is,
 * so every other byte (comments, spacing, order, untouched entries) stays as written. The result is re-parsed and compared before it is returned.
 * @param {string} text @param {string} file @param {'answers'|'waivers'} section @param {string} id @param {Record<string, any>} entry
 */
function upsert(text, file, section, id, entry) {
  const doc = parseChecked(text, file);
  const top = /** @type {YAML.YAMLMap} */ (doc.contents);
  const pair = top.items.find(p => /** @type {any} */ (p.key).value === section);
  const frag = (/** @type {number} */ col) => YAML.stringify({ [id]: entry }, { lineWidth: 0 }).trimEnd().split('\n').map(l => ' '.repeat(col) + l).join('\n');
  const eol = (/** @type {number} */ pos) => { const n = text.indexOf('\n', pos); return n === -1 ? text.length : n; };
  let out;
  const node = pair ? pair.value : null;
  if (YAML.isMap(node) && !node.flow && node.items.length) {
    const col = rangeOf(node.items[0].key)[0] - (text.lastIndexOf('\n', rangeOf(node.items[0].key)[0]) + 1);
    const same = node.items.find(p => /** @type {any} */ (p.key).value === id);
    if (same) out = text.slice(0, rangeOf(same.key)[0]) + frag(col).slice(col) + text.slice(contentEnd(text, same.value));
    else {
      const last = node.items[node.items.length - 1];
      const at = eol(contentEnd(text, last.value));
      out = `${text.slice(0, at)}\n${frag(col)}${text.slice(at)}`;
    }
  } else if (YAML.isMap(node) && node.flow && !node.items.length) {
    const start = text.slice(0, rangeOf(node)[0]).replace(/[ \t]+$/, '').length;
    out = `${text.slice(0, start)}\n${frag(2)}${text.slice(rangeOf(node)[1])}`;
  } else if (!pair) out = `${text}${text.endsWith('\n') ? '' : '\n'}${section}:\n${frag(2)}\n`;
  else if (YAML.isScalar(node) && node.value === null) out = `${text.slice(0, eol(rangeOf(pair.key)[1]))}\n${frag(2)}${text.slice(eol(rangeOf(pair.key)[1]))}`;
  else throw new Error(`${file}: ${section} must be a block mapping (or empty)`);
  // Safety net: the new text must parse, hold this entry, and be otherwise the same document.
  const want = YAML.parse(text);
  want[section] = { ...(want[section] || {}), [id]: entry };
  const got = YAML.parse(out);
  if (!sameJson(got, want)) throw new Error(`${file}: could not edit ${section} safely; the file was left as it was`);
  return out;
}
/** @param {any} x @param {any} y deep equality of parsed YAML */
function sameJson(x, y) {
  if (Array.isArray(x) || Array.isArray(y)) return Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((v, i) => sameJson(v, y[i]));
  if (x && y && typeof x === 'object' && typeof y === 'object') { const kx = Object.keys(x); return kx.length === Object.keys(y).length && kx.every(k => Object.hasOwn(y, k) && sameJson(x[k], y[k])); }
  return x === y;
}
/** @param {YAML.Document} doc */
const render = doc => doc.toString({ lineWidth: 0 });

/** @param {Args} a @param {Deps} d @param {string} slotId a slot of the pack, or a thrown error */
function slotOf(a, d, slotId) {
  const ctx = d.loadContext(a.root, null, { required: true });
  const slot = ctx.slots.find((/** @type {any} */ s) => s.id === slotId);
  if (!slot) throw new Error(`no slot "${slotId}" in this pack`);
  return { ctx, slot };
}
/** One line saying where a slot stands after a write. */
function statusLine(/** @type {Args} */ a, /** @type {Deps} */ d, /** @type {string} */ id) {
  const r = d.evaluateContext(d.loadContext(a.root, null, { required: true }), a.root, a.today);
  const s = r.slots.find((/** @type {any} */ x) => x.id === id);
  return `STATUS ${id} ${s.status}${s.problem ? `: ${s.problem}` : ''}`;
}

// ───────────────────────── init, answer, waive ─────────────────────────
/** @param {Args} a @param {Deps} d @returns {Result} */
function init(a, d) {
  const file = join(a.root, ANSWERS);
  if (existsSync(file)) return { code: 1, out: [`INIT REFUSED ${ANSWERS} already exists`] };
  const pack = a.opts.pack;
  if (!pack || !pack.trim()) throw new Error('init needs --pack <name>');
  const modules = a.opts.modules ? a.opts.modules.split(',').map(m => m.trim()).filter(Boolean) : [];
  // loadContext checks the modules exist and the slot files are valid before anything is written
  d.loadContext(a.root, null, { required: false, doc: { modules } });
  const doc = new YAML.Document({ pack, modules, answers: {}, waivers: {} });
  doc.commentBefore = ` Readiness answers for ${pack}. Written by: readiness.mjs answer / waive. Each answer needs said_on; a waiver needs a reason and review_by.`;
  writeText(file, render(doc));
  return { code: 0, out: [`INIT ${ANSWERS} created for ${pack}${modules.length ? ` with modules ${modules.join(', ')}` : ''}`] };
}

/** @param {Args} a @param {Deps} d @returns {Result} */
function answer(a, d) {
  const id = a.positional[0];
  const { ctx, slot } = slotOf(a, d, id);
  if (a.opts.value === undefined) throw new Error('answer needs --value <YAML or JSON text>');
  const saidOn = a.opts['said-on'] ?? a.today;
  if (!d.isRealDate(saidOn)) throw new Error(`--said-on must be a date like 2026-12-17, got "${saidOn}"`);
  const waivers = d.isObject(ctx.doc.waivers) ? ctx.doc.waivers : {};
  if (Object.hasOwn(waivers, id)) return { code: 1, out: [`ANSWER REFUSED ${id}: has a waiver: remove it first`] };
  /** @type {any} */ let value;
  try { value = YAML.parse(a.opts.value); } catch { return { code: 1, out: [`ANSWER REFUSED ${id}: the value is not valid YAML or JSON`, `HINT ${slot.reject_hint}`] }; }
  const r = value === null || value === undefined
    ? { problem: 'needs a value' }
    : d.checkValue(slot, value, { root: a.root, limits: ctx.limits, privateRoots: ctx.privateRoots });
  if (r.problem) return { code: 1, out: [`ANSWER REFUSED ${id}: ${r.problem}`, `HINT ${slot.reject_hint}`] };
  /** @type {Record<string, any>} */ const entry = { value, said_on: saidOn };
  if (a.opts.words !== undefined) entry.words = a.opts.words;
  if (a.opts.source !== undefined) entry.source = a.opts.source;
  writeText(ctx.file, upsert(readFileSync(ctx.file, 'utf8'), ctx.file, 'answers', id, entry));
  return { code: 0, out: [`ANSWER ${id} recorded`, statusLine(a, d, id)] };
}

/** @param {Args} a @param {Deps} d @returns {Result} */
function waive(a, d) {
  const id = a.positional[0];
  const { ctx } = slotOf(a, d, id);
  const reason = a.opts.reason;
  const reviewBy = a.opts['review-by'];
  if (reason === undefined || !reason.trim()) return { code: 1, out: [`WAIVE REFUSED ${id}: --reason needs a reason`] };
  if (!d.isRealDate(reviewBy)) return { code: 1, out: [`WAIVE REFUSED ${id}: --review-by must be a date like 2027-03-31`] };
  if (reviewBy < a.today) return { code: 1, out: [`WAIVE REFUSED ${id}: --review-by ${reviewBy} is in the past (today ${a.today})`] };
  const answers = d.isObject(ctx.doc.answers) ? ctx.doc.answers : {};
  if (Object.hasOwn(answers, id)) return { code: 1, out: [`WAIVE REFUSED ${id}: has an answer: a slot has an answer or a waiver, not both`] };
  // SER-A11 card 1: a waiver on a slot another slot depends on is refused, unless every one of those slots is itself waived.
  const status = new Map(d.evaluateContext(ctx, a.root, a.today).slots.map((/** @type {any} */ x) => [x.id, x.status]));
  const needs = ctx.slots.filter((/** @type {any} */ x) => (x.depends_on || []).includes(id) && status.get(x.id) !== 'waived').map((/** @type {any} */ x) => x.id);
  if (needs.length) return { code: 1, out: [`WAIVE REFUSED ${id}: ${needs.join(', ')} depend on it; answer it, or waive them first`] };
  writeText(ctx.file, upsert(readFileSync(ctx.file, 'utf8'), ctx.file, 'waivers', id, { reason, review_by: reviewBy }));
  return { code: 0, out: [`WAIVE ${id} until ${reviewBy}`, statusLine(a, d, id)] };
}

/**
 * Remove a slot's waiver by cutting its lines out of the file text; every other byte stays as written. Re-parsed and compared before it is returned.
 * @param {Args} a @param {Deps} d @returns {Result}
 */
function unwaive(a, d) {
  const id = a.positional[0];
  const { ctx } = slotOf(a, d, id);
  const waivers = d.isObject(ctx.doc.waivers) ? ctx.doc.waivers : {};
  if (!Object.hasOwn(waivers, id)) return { code: 1, out: [`UNWAIVE REFUSED ${id}: has no waiver`] };
  const text = readFileSync(ctx.file, 'utf8');
  const doc = parseChecked(text, ctx.file);
  const pair = /** @type {YAML.YAMLMap} */ (doc.contents).items.find(p => /** @type {any} */ (p.key).value === 'waivers');
  const map = pair ? pair.value : null;
  if (!YAML.isMap(map) || map.flow) throw new Error(`${ctx.file}: waivers must be a block mapping`);
  const entry = map.items.find(p => /** @type {any} */ (p.key).value === id);
  if (!entry) throw new Error(`${ctx.file}: could not find the waiver for ${id}`);
  const from = text.lastIndexOf('\n', rangeOf(entry.key)[0]) + 1;
  const end = text.indexOf('\n', contentEnd(text, entry.value));
  const out = text.slice(0, from) + (end === -1 ? '' : text.slice(end + 1));
  const want = YAML.parse(text);
  delete want.waivers[id];
  const got = YAML.parse(out);
  if (!sameJson({ ...got, waivers: got.waivers ?? {} }, { ...want, waivers: want.waivers ?? {} })) throw new Error(`${ctx.file}: could not remove the waiver safely; the file was left as it was`);
  writeText(ctx.file, out);
  return { code: 0, out: [`UNWAIVE ${id} removed`, statusLine(a, d, id)] };
}

// ───────────────────────── regen ─────────────────────────
/** @param {any} obj @param {string} path @returns {{found: boolean, value: any}} */
function getPath(obj, path) {
  let cur = obj;
  for (const k of path.split('.')) {
    if (!d0.isObject(cur) || !Object.hasOwn(cur, k)) return { found: false, value: undefined };
    cur = cur[k];
  }
  return { found: true, value: cur };
}
/** @param {any} obj @param {string} path @param {any} value */
function setPath(obj, path, value) {
  const keys = path.split('.');
  let cur = obj;
  for (const k of keys.slice(0, -1)) {
    if (!Object.hasOwn(cur, k)) cur[k] = {};
    else if (!d0.isObject(cur[k])) throw new Error(`cannot set ${path}: ${k} is not an object`);
    cur = cur[k];
  }
  cur[keys[keys.length - 1]] = value;
}
/** @param {any} x @param {any} y */
function sameValue(x, y) {
  if (Array.isArray(x) || Array.isArray(y)) return Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((v, i) => sameValue(v, y[i]));
  if (d0.isObject(x) && d0.isObject(y)) { const kx = Object.keys(x); return kx.length === Object.keys(y).length && kx.every(k => Object.hasOwn(y, k) && sameValue(x[k], y[k])); }
  return x === y;
}
/** @type {Deps} set per call: the helpers the small functions above share */
let d0 = /** @type {any} */ (null);

/** @param {Args} a @param {Deps} d @returns {Result} */
function regen(a, d) {
  const check = a.flags.has('check');
  const write = a.flags.has('write');
  if (check === write) throw new Error('regen needs exactly one of --check or --write');
  const ctx = d.loadContext(a.root, a.positional[0] ?? null, { required: true });
  const r = d.evaluateContext(ctx, a.root, a.today);
  /** @type {Map<string, any>} */ const files = new Map();
  /** @type {Set<string>} */ const touched = new Set();
  /** @type {string[]} */ const out = [];
  let diffs = 0; let same = 0;
  const skipped = { waived: 0, missing: 0, failing: 0 };
  for (const slot of ctx.slots) {
    if (!slot.writes) continue;
    const st = r.slots.find((/** @type {any} */ x) => x.id === slot.id).status;
    if (st !== 'ok') { skipped[st === 'waived' ? 'waived' : st === 'missing' ? 'missing' : 'failing']++; continue; }
    const { file, key } = slot.writes;
    if (!files.has(file)) {
      const abs = resolve(a.root, file);
      if (!existsSync(abs)) throw new Error(`${file}: not found (slot ${slot.id} writes it)`);
      try { files.set(file, JSON.parse(readFileSync(abs, 'utf8'))); } catch { throw new Error(`${file}: not valid JSON`); }
    }
    const value = ctx.doc.answers[slot.id].value;
    const cur = getPath(files.get(file), key);
    if (cur.found && sameValue(cur.value, value)) { same++; continue; }
    diffs++;
    if (check) out.push(`DIFF ${slot.id} ${file} ${key}`);
    else { setPath(files.get(file), key, structuredClone(value)); touched.add(file); }
  }
  if (write) for (const file of touched) writeText(resolve(a.root, file), `${JSON.stringify(files.get(file), null, 2)}\n`);
  const skip = `skipped ${skipped.waived + skipped.missing + skipped.failing} (waived ${skipped.waived}, missing ${skipped.missing}, failing ${skipped.failing})`;
  if (write) out.push(`REGEN write: set ${diffs} key${diffs === 1 ? '' : 's'} in ${touched.size} file${touched.size === 1 ? '' : 's'}, unchanged ${same}, ${skip}`);
  else out.push(`REGEN check: ${diffs} difference${diffs === 1 ? '' : 's'}, same ${same}, ${skip}`);
  return { code: check && diffs ? 1 : 0, out };
}

// ───────────────────────── coverage ─────────────────────────
/** @param {string} root @param {string[]} patterns config_files with a * in the file name only */
function expandFiles(root, patterns) {
  /** @type {string[]} */ const out = [];
  for (const pat of patterns) {
    if (!basename(pat).includes('*')) {
      if (!existsSync(join(root, pat))) throw new Error(`${pat}: listed in config/readiness/pack.json but not found`);
      out.push(pat);
      continue;
    }
    const dir = dirname(pat);
    const re = new RegExp(`^${basename(pat).split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`);
    const names = existsSync(join(root, dir)) ? readdirSync(join(root, dir)).filter(n => re.test(n)).sort() : [];
    out.push(...names.map(n => (dir === '.' ? n : `${dir}/${n}`)));
  }
  return [...new Set(out)];
}
/** Leaf key paths in file order: an array, scalar or empty object is a leaf; a key named note is skipped. @param {any} v @param {string} prefix @param {string[]} out */
function leaves(v, prefix, out) {
  if (d0.isObject(v) && Object.keys(v).length) { for (const [k, x] of Object.entries(v)) if (k !== 'note') leaves(x, prefix ? `${prefix}.${k}` : k, out); }
  else if (prefix) out.push(prefix);
}

/** Does a pack.json file pattern (a * in the file name only) name this file? @param {string} pat @param {string} file */
function fileMatches(pat, file) {
  const re = new RegExp(`^${pat.split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`);
  return re.test(file);
}
/** Key `k` is `base` or lies under it. @param {string} k @param {string} base */
const underKey = (k, base) => k === base || k.startsWith(`${base}.`);

/** @param {Args} a @param {Deps} d @returns {Result} */
function coverage(a, d) {
  const explicit = a.positional[0] ?? null;
  const ctx = d.loadContext(a.root, explicit, { required: explicit !== null });
  /** @type {string[]} */ const out = [];
  let total = 0; let uncovered = 0; let notAsked = 0;
  const files = expandFiles(a.root, ctx.pack.config_files);
  const norm = (/** @type {string} */ f) => f.split('/').filter((/** @type {string} */ x) => x && x !== '.').join('/');
  const writes = ctx.slots.filter((/** @type {any} */ s) => s.writes).map((/** @type {any} */ s) => ({ slot: s.id, file: norm(s.writes.file), key: s.writes.key }));
  /** @type {{file: string, key?: string, reason: string}[]} */ const skip = ctx.pack.not_asked || [];
  // a key is written by a slot or listed as not asked, never both
  for (const w of writes) for (const n of skip) {
    if (fileMatches(norm(n.file), w.file) && (n.key === undefined || underKey(w.key, n.key) || underKey(n.key, w.key))) {
      throw new Error(`${w.file} ${w.key}: written by slot ${w.slot} and listed as not asked in config/readiness/pack.json`);
    }
  }
  for (const n of skip) out.push(`NOT ASKED ${n.file}${n.key === undefined ? '' : ` ${n.key}`}: ${n.reason}`);
  for (const file of files) {
    let json;
    try { json = JSON.parse(readFileSync(join(a.root, file), 'utf8')); } catch { throw new Error(`${file}: not valid JSON`); }
    /** @type {string[]} */ const keys = [];
    leaves(json, '', keys);
    for (const k of keys) {
      total++;
      if (writes.some((/** @type {any} */ w) => w.file === file && underKey(k, w.key))) continue;
      if (skip.some(n => fileMatches(norm(n.file), file) && (n.key === undefined || underKey(k, n.key)))) { notAsked++; continue; }
      uncovered++;
      out.push(`UNCOVERED ${file} ${k}`);
    }
  }
  out.push(`COVERAGE ${uncovered} of ${total} config key${total === 1 ? '' : 's'} not written by any slot, in ${files.length} file${files.length === 1 ? '' : 's'}${skip.length ? `; ${notAsked} listed as not asked` : ''}`);
  return { code: a.flags.has('strict') && uncovered ? 1 : 0, out };
}

/** @param {string} sub @param {Args} a @param {Deps} d @returns {Result} */
export function runCommand(sub, a, d) {
  d0 = d;
  if (sub === 'init') return init(a, d);
  if (sub === 'answer') return answer(a, d);
  if (sub === 'waive') return waive(a, d);
  if (sub === 'unwaive') return unwaive(a, d);
  if (sub === 'regen') return regen(a, d);
  if (sub === 'coverage') return coverage(a, d);
  throw new Error(`unknown command ${sub}`);
}
