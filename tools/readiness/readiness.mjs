// @ts-check
// Purpose: readiness gate. Loads setup-question slots (config/readiness/), checks a pack.answers.yaml against four threshold kinds
//          (present, valid, sufficient, consistent) and renders a report. Imports node built-ins and yaml only: the engine will move out.
// Usage: node tools/readiness/readiness.mjs [answers.yaml] [--report <path>] [--today YYYY-MM-DD] [--root <dir>]
//        exit 0 PASS, 1 FAIL, 2 error (no answers file, YAML that does not parse, invalid slot file, unknown module). An error is never a pass.
// Output: one line `READINESS PASS|FAIL must x/y should x/y waived n blockers n`, then the report unless --report is given.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import YAML from 'yaml';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LEVELS = ['must', 'should'];
const SLOT_FIELDS = ['id', 'ask', 'level', 'validate', 'reject_hint', 'writes', 'depends_on'];
const HOME_KINDS = ['check', 'judged', 'human'];

/** @typedef {{id: string, ask: string, level: 'must'|'should', validate: Record<string, any>[], reject_hint: string, writes: {file: string, key: string}|null, depends_on: string[]}} Slot */
/** @typedef {{slot: string, level: string, kind: string, problem: string, ask: string}} Problem */

/** @param {string} s true for a real calendar date written YYYY-MM-DD */
function isRealDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** @param {any} v */
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
/** Non-empty: a text with characters, a list or object with members, any number or boolean. @param {any} v */
function nonEmpty(v) {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.length > 0;
  if (isObject(v)) return Object.keys(v).length > 0;
  return true;
}
/** @param {any} v */
const wordCount = v => String(v).trim().split(/\s+/).filter(Boolean).length;
/** @param {any} v */
const show = v => (typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v) ?? 'undefined');

// ───────────────────────── validators: one table, each with its kind ─────────────────────────
/**
 * run(value, params, ctx) returns {problem?: string, notes?: string[]}; no problem = pass.
 * ctx: {root, limits, other(slotId) -> {ok: boolean, value: any}} (other = another slot's base state, for consistent validators).
 * @type {Record<string, {kind: 'valid'|'sufficient'|'consistent', run: (value: any, params: any, ctx: any) => {problem?: string, notes?: string[]}}>}
 */
export const VALIDATORS = {
  text: {
    kind: 'valid',
    run: (v, p) => (typeof v === 'string' && wordCount(v) >= p.min_words ? {} : { problem: `needs a text of at least ${p.min_words} words` }),
  },
  one_of: {
    kind: 'valid',
    run: (v, p) => (Array.isArray(p.values) && p.values.includes(v) ? {} : { problem: `${show(v)} is not one of ${(p.values || []).join(', ')}` }),
  },
  object: {
    kind: 'valid',
    run: (v, p) => {
      if (!isObject(v)) return { problem: 'needs an object' };
      const missing = (p.fields || []).filter((/** @type {string} */ f) => !nonEmpty(v[f]));
      if (missing.length) return { problem: `missing or empty: ${missing.join(', ')}` };
      const notLists = (p.lists || []).filter((/** @type {string} */ f) => !Array.isArray(v[f]) || !v[f].length);
      return notLists.length ? { problem: `needs a non-empty list: ${notLists.join(', ')}` } : {};
    },
  },
  list: {
    kind: 'valid',
    run: (v, p) => {
      if (!Array.isArray(v)) return { problem: 'needs a list' };
      for (const [i, item] of v.entries()) {
        const fields = p.item_fields || [];
        if (!fields.length) continue;
        const bad = !isObject(item) ? fields : fields.filter((/** @type {string} */ f) => !nonEmpty(item[f]));
        if (bad.length) return { problem: `item ${i + 1}: missing or empty ${bad.join(', ')}` };
      }
      return {};
    },
  },
  min_items: {
    kind: 'sufficient',
    run: (v, p) => (Array.isArray(v) && v.length >= p.n ? {} : { problem: `needs at least ${p.n} item${p.n === 1 ? '' : 's'}, has ${Array.isArray(v) ? v.length : 0}` }),
  },
  sources_exist: {
    kind: 'valid',
    run: (v, _p, ctx) => {
      if (!Array.isArray(v)) return { problem: 'needs a list of sources' };
      const problems = [];
      const notes = [];
      let rootReal;
      try { rootReal = realpathSync(ctx.root); } catch { rootReal = resolve(ctx.root); }
      for (const [i, s] of v.entries()) {
        const tag = `source ${i + 1}`;
        if (!isObject(s) || (!nonEmpty(s.path) && !nonEmpty(s.url))) { problems.push(`${tag}: needs a path or a url`); continue; }
        if (nonEmpty(s.path)) {
          const abs = resolve(ctx.root, String(s.path));
          const rel = relative(resolve(ctx.root), abs);
          if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) { problems.push(`${tag}: ${s.path} is outside the pack root`); continue; }
          if (!existsSync(abs)) { problems.push(`${tag}: ${s.path} does not exist`); continue; }
          const real = relative(rootReal, realpathSync(abs));
          if (real.startsWith('..') || isAbsolute(real)) { problems.push(`${tag}: ${s.path} resolves outside the pack root`); continue; }
          if (nonEmpty(s.sha256)) {
            const got = createHash('sha256').update(readFileSync(abs)).digest('hex');
            if (got !== String(s.sha256).toLowerCase()) problems.push(`${tag}: ${s.path} sha256 does not match the file`);
          }
        } else notes.push(`source ${i + 1}: url ${s.url} not fetched, unverified`);
      }
      return { problem: problems.length ? problems.join('; ') : undefined, notes };
    },
  },
  each_has_home: {
    kind: 'consistent',
    run: (v, p, ctx) => {
      const gates = ctx.other(p.gates_slot);
      if (!gates.ok) return { problem: `waits for ${p.gates_slot}` };
      const names = new Set((Array.isArray(gates.value) ? gates.value : []).map((/** @type {any} */ g) => (isObject(g) ? g.name : g)));
      for (const [i, item] of (Array.isArray(v) ? v : []).entries()) {
        const h = isObject(item) ? item.home : undefined;
        if (!isObject(h) || !HOME_KINDS.includes(h.kind) || !nonEmpty(h.ref)) return { problem: `item ${i + 1}: home must be {kind: check | judged | human, ref}` };
        if (h.kind === 'human' && !names.has(h.ref)) return { problem: `item ${i + 1}: human gate ${show(h.ref)} is not in ${p.gates_slot}` };
      }
      return {};
    },
  },
  covers_outputs: {
    kind: 'consistent',
    run: (v, p, ctx) => {
      const unit = ctx.other(p.outputs_slot);
      if (!unit.ok) return { problem: `waits for ${p.outputs_slot}` };
      if (!isObject(v)) return { problem: 'needs a map of output to {to, who}' };
      const outputs = (unit.value.outputs || []).map((/** @type {any} */ o) => (isObject(o) ? o.name ?? o.id : o));
      const missing = outputs.filter((/** @type {string} */ o) => !isObject(v[o]) || !nonEmpty(v[o].to) || !nonEmpty(v[o].who));
      if (missing.length) return { problem: `no destination ({to, who}) for output: ${missing.join(', ')}` };
      const extra = Object.keys(v).filter(k => !outputs.includes(k));
      return extra.length ? { problem: `destination for an output not in ${p.outputs_slot}: ${extra.join(', ')}` } : {};
    },
  },
  within_limits: {
    kind: 'consistent',
    run: (v, _p, ctx) => {
      const posInt = (/** @type {any} */ n) => Number.isInteger(n) && n > 0;
      if (!isObject(v) || !posInt(v.per_run_tokens)) return { problem: 'per_run_tokens must be a positive whole number' };
      if (!posInt(v.calls_per_run)) return { problem: 'calls_per_run must be a positive whole number' };
      const max = ctx.limits && ctx.limits.max_calls_per_run;
      return v.calls_per_run <= max ? {} : { problem: `calls_per_run ${v.calls_per_run} is above the limit of ${max} (config/readiness/limits.json)` };
    },
  },
};

// ───────────────────────── slots ─────────────────────────
/** @param {string} root @param {string} rel @returns {any} */
function readYaml(root, rel) {
  const file = join(root, rel);
  if (!existsSync(file)) throw new Error(`${rel}: not found`);
  try { return YAML.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${rel}: YAML does not parse (${/** @type {Error} */ (e).message.split('\n')[0]})`); }
}

/**
 * Slots from config/readiness/core.yaml, then config/readiness/modules/<name>.yaml for each module named, in that order.
 * Throws on a missing or unparsable file, a wrong shape, or an unknown module.
 * @param {string} root @param {string[]} modules @returns {Slot[]}
 */
export function loadSlots(root, modules) {
  const files = ['config/readiness/core.yaml'];
  for (const m of modules || []) {
    if (typeof m !== 'string' || !/^[a-z0-9._-]+$/.test(m) || !existsSync(join(root, `config/readiness/modules/${m}.yaml`))) throw new Error(`unknown module "${m}" (config/readiness/modules/${m}.yaml)`);
    files.push(`config/readiness/modules/${m}.yaml`);
  }
  /** @type {Slot[]} */
  const slots = [];
  for (const f of files) {
    const doc = readYaml(root, f);
    if (!isObject(doc) || doc.schema_version !== 1 || !Array.isArray(doc.slots)) throw new Error(`${f}: needs schema_version: 1 and a slots list`);
    slots.push(...doc.slots);
  }
  return slots;
}

/** @param {Slot[]} slots @returns {string[]} problems */
export function validateSlots(slots) {
  const problems = [];
  const ids = new Set();
  for (const [i, s] of slots.entries()) {
    const tag = `slot ${isObject(s) && typeof s.id === 'string' ? s.id : `#${i + 1}`}`;
    if (!isObject(s)) { problems.push(`${tag}: not an object`); continue; }
    for (const f of SLOT_FIELDS) if (!Object.hasOwn(s, f)) problems.push(`${tag}: missing field ${f}`);
    if (typeof s.id === 'string') {
      if (!/^[a-z0-9._]+$/.test(s.id)) problems.push(`${tag}: id must use a-z 0-9 . _ only`);
      if (ids.has(s.id)) problems.push(`${tag}: duplicate id`);
      ids.add(s.id);
    } else if (Object.hasOwn(s, 'id')) problems.push(`${tag}: id must be a string`);
    for (const f of ['ask', 'reject_hint']) if (Object.hasOwn(s, f) && !nonEmpty(s[f])) problems.push(`${tag}: ${f} is empty`);
    if (Object.hasOwn(s, 'level') && !LEVELS.includes(s.level)) problems.push(`${tag}: unknown level ${show(s.level)} (must | should)`);
    if (Object.hasOwn(s, 'validate')) {
      if (!Array.isArray(s.validate) || !s.validate.length) problems.push(`${tag}: validate needs at least one validator`);
      else for (const v of s.validate) {
        const names = isObject(v) ? Object.keys(v) : [];
        if (names.length !== 1) problems.push(`${tag}: each validate entry is {<validator>: {params}}`);
        else if (!Object.hasOwn(VALIDATORS, names[0])) problems.push(`${tag}: unknown validator ${names[0]}`);
        else if (!isObject(v[names[0]])) problems.push(`${tag}: ${names[0]} params must be an object (use {} for none)`);
      }
    }
    if (Object.hasOwn(s, 'depends_on') && (!Array.isArray(s.depends_on) || s.depends_on.some((/** @type {any} */ d) => typeof d !== 'string'))) problems.push(`${tag}: depends_on must be a list of slot ids`);
    if (Object.hasOwn(s, 'writes') && s.writes !== null && !(isObject(s.writes) && nonEmpty(s.writes.file) && nonEmpty(s.writes.key))) problems.push(`${tag}: writes must be {file, key} or null`);
  }
  const byId = new Map(slots.filter(s => isObject(s) && typeof s.id === 'string').map(s => [s.id, s]));
  for (const s of byId.values()) for (const d of Array.isArray(s.depends_on) ? s.depends_on : []) if (!byId.has(d)) problems.push(`slot ${s.id}: depends_on names no slot: ${d}`);
  // dependency cycles: depth-first, report each cycle once
  const state = new Map();
  /** @param {string} id @param {string[]} path */
  const visit = (id, path) => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) { problems.push(`dependency cycle: ${[...path.slice(path.indexOf(id)), id].join(' -> ')}`); return; }
    state.set(id, 1);
    const s = byId.get(id);
    for (const d of s && Array.isArray(s.depends_on) ? s.depends_on : []) if (byId.has(d)) visit(d, [...path, id]);
    state.set(id, 2);
  };
  for (const id of byId.keys()) visit(id, []);
  return problems;
}

// ───────────────────────── evaluator ─────────────────────────
/**
 * @param {any} answersDoc parsed pack.answers.yaml
 * @param {Slot[]} slots @param {{root: string, today: string, limits: any}} opts
 */
export function evaluate(answersDoc, slots, { root, today, limits }) {
  const doc = isObject(answersDoc) ? answersDoc : {};
  const answers = isObject(doc.answers) ? doc.answers : {};
  const waivers = isObject(doc.waivers) ? doc.waivers : {};
  const byId = new Map(slots.map(s => [s.id, s]));
  /** @type {Problem[]} */ const found = [];
  /** @type {string[]} */ const notes = [];
  /** @type {Record<string, boolean>} */ const okById = {};
  let waived = 0;
  const counts = { must: { ok: 0, total: 0 }, should: { ok: 0, total: 0 } };

  /** Is an answer present? @param {string} id */
  const hasValue = id => isObject(answers[id]) && answers[id].value !== undefined && answers[id].value !== null;
  /** @param {Slot} s */
  const split = s => ({ base: s.validate.filter(v => VALIDATORS[Object.keys(v)[0]].kind !== 'consistent'), consistent: s.validate.filter(v => VALIDATORS[Object.keys(v)[0]].kind === 'consistent') });
  /** @type {Map<string, boolean>} */ const baseMemo = new Map();
  /** A slot's own non-consistent validators pass on its answer. @param {string} id */
  const baseOk = id => {
    if (baseMemo.has(id)) return /** @type {boolean} */ (baseMemo.get(id));
    const s = byId.get(id);
    let ok = !!s && hasValue(id);
    if (s && ok) for (const v of split(s).base) {
      const name = Object.keys(v)[0];
      if (VALIDATORS[name].run(answers[id].value, v[name], { root, limits, other }).problem) { ok = false; break; }
    }
    baseMemo.set(id, ok);
    return ok;
  };
  /** @param {string} id */
  const other = id => ({ ok: baseOk(id), value: hasValue(id) ? answers[id].value : undefined });

  /** @param {Slot|null} s @param {string} id @param {string} kind @param {string} problem */
  const add = (s, id, kind, problem) => found.push({ slot: id, level: s ? s.level : 'must', kind, problem, ask: s ? s.reject_hint : 'Remove it, or add the slot it names.' });

  for (const id of [...Object.keys(answers), ...Object.keys(waivers)]) {
    if (!byId.has(id) && !found.some(p => p.slot === id && p.problem.startsWith('no slot'))) add(null, id, 'present', 'no slot with this id: an answer or waiver names an unknown slot');
  }

  for (const s of slots) {
    counts[s.level].total++;
    const a = isObject(answers[s.id]) ? answers[s.id] : null;
    const answered = a !== null && hasValue(s.id);
    const hasWaiver = Object.hasOwn(waivers, s.id);
    if (a !== null && !answered) add(s, s.id, 'present', 'answer has no value');
    if (answered && hasWaiver) { add(s, s.id, 'present', 'has an answer and a waiver: keep one'); continue; }
    if (hasWaiver) {
      const w = waivers[s.id];
      if (!isObject(w) || !nonEmpty(w.reason)) { add(s, s.id, 'present', 'waiver has no reason'); continue; }
      if (typeof w.review_by !== 'string' || !isRealDate(w.review_by)) { add(s, s.id, 'present', 'waiver review_by must be a date like 2027-03-31'); continue; }
      if (w.review_by < today) { add(s, s.id, 'present', `waiver expired on ${w.review_by}: it no longer applies`); continue; }
      waived++;
      continue;
    }
    if (!answered) { if (a === null) add(s, s.id, 'present', 'not answered'); continue; }
    if (!isRealDate(a.said_on)) { add(s, s.id, 'present', 'answer has no said_on date (YYYY-MM-DD)'); continue; }
    // validators in order; the first failure is the problem (one question at a time)
    let failed = false;
    for (const v of s.validate) {
      const name = Object.keys(v)[0];
      const val = VALIDATORS[name];
      const r = val.run(a.value, v[name], { root, limits, other });
      for (const n of r.notes || []) notes.push(`${s.id}: ${n}`);
      if (r.problem) { add(s, s.id, val.kind, r.problem); failed = true; break; }
    }
    if (!failed) { okById[s.id] = true; counts[s.level].ok++; }
  }

  const rank = (/** @type {Problem} */ p) => (p.level === 'should' ? 1 : 0);
  const order = new Map(slots.map((s, i) => [s.id, i]));
  found.sort((x, y) => rank(x) - rank(y) || (order.get(x.slot) ?? 1e9) - (order.get(y.slot) ?? 1e9));
  const blockers = found.filter(p => p.level !== 'should');
  const warnings = found.filter(p => p.level === 'should');
  return { verdict: blockers.length ? 'FAIL' : 'PASS', must: counts.must, should: counts.should, waived, blockers, warnings, notes };
}

/** @param {ReturnType<typeof evaluate>} r @param {string} pack */
export function renderReport(r, pack) {
  const cell = (/** @type {string} */ t) => String(t).replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const lines = [
    `# Readiness: ${pack} — ${r.verdict}`,
    '',
    `must ${r.must.ok}/${r.must.total} · should ${r.should.ok}/${r.should.total} · waived ${r.waived} · blockers ${r.blockers.length} · warnings ${r.warnings.length}`,
    '',
  ];
  const rows = [...r.blockers, ...r.warnings];
  if (rows.length) {
    lines.push('| Slot | Level | Kind | Problem | Ask instead |', '|---|---|---|---|---|');
    for (const p of rows) lines.push(`| ${cell(p.slot)} | ${p.level} | ${p.kind} | ${cell(p.problem)} | ${cell(p.ask)} |`);
    lines.push('');
  }
  if (r.notes.length) lines.push('## Notes', '', ...r.notes.map(n => `- ${n}`), '');
  return lines.join('\n');
}

/** @param {ReturnType<typeof evaluate>} r */
const summaryLine = r => `READINESS ${r.verdict} must ${r.must.ok}/${r.must.total} should ${r.should.ok}/${r.should.total} waived ${r.waived} blockers ${r.blockers.length}`;

function main() {
  const argv = process.argv.slice(2);
  /** @type {{answers: string|null, report: string|null, today: string, root: string}} */
  const args = { answers: null, report: null, today: new Date().toISOString().slice(0, 10), root: REPO_ROOT };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--report') args.report = argv[++i] ?? '';
    else if (argv[i] === '--today') args.today = argv[++i] ?? '';
    else if (argv[i] === '--root') args.root = resolve(argv[++i] ?? '');
    else if (argv[i].startsWith('--')) throw new Error(`unknown option ${argv[i]}`);
    else if (args.answers === null) args.answers = argv[i];
    else throw new Error(`unexpected argument ${argv[i]}`);
  }
  if (args.report === '') throw new Error('--report needs a path');
  if (!isRealDate(args.today)) throw new Error(`--today must be a date like 2026-12-17, got "${args.today}"`);
  const file = args.answers ? resolve(args.answers) : join(args.root, 'pack.answers.yaml');
  if (!existsSync(file)) throw new Error('no pack.answers.yaml: the interview writes it (SER-R2/R3)');
  let doc;
  try { doc = YAML.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${file}: YAML does not parse (${/** @type {Error} */ (e).message.split('\n')[0]})`); }
  if (!isObject(doc)) throw new Error(`${file}: needs a mapping with pack, modules, answers and waivers`);
  const modules = doc.modules === undefined || doc.modules === null ? [] : doc.modules;
  if (!Array.isArray(modules)) throw new Error(`${file}: modules must be a list`);
  const slots = loadSlots(args.root, modules);
  const bad = validateSlots(slots);
  if (bad.length) throw new Error(`invalid slot file:\n  ${bad.slice(0, 10).join('\n  ')}`);
  let limits;
  try { limits = JSON.parse(readFileSync(join(args.root, 'config/readiness/limits.json'), 'utf8')); } catch (e) { throw new Error(`config/readiness/limits.json: ${/** @type {Error} */ (e).message}`); }
  if (!Number.isInteger(limits.max_calls_per_run) || limits.max_calls_per_run < 1) throw new Error('config/readiness/limits.json: max_calls_per_run must be a positive whole number');
  const result = evaluate(doc, slots, { root: args.root, today: args.today, limits });
  const report = renderReport(result, typeof doc.pack === 'string' && doc.pack ? doc.pack : '(unnamed pack)');
  console.log(summaryLine(result));
  if (args.report) {
    mkdirSync(dirname(resolve(args.report)), { recursive: true });
    writeFileSync(args.report, report);
  } else console.log(report);
  process.exit(result.verdict === 'PASS' ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (e) {
    console.error(`READINESS ERROR ${/** @type {Error} */ (e).message}`);
    process.exit(2);
  }
}
