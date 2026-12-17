// @ts-check
// Purpose: readiness gate. Loads setup-question slots (config/readiness/), checks a pack.answers.yaml against four threshold kinds
//          (present, valid, sufficient, consistent) and renders a report. Imports node built-ins, yaml and its own sibling files only: the engine will move out.
// Usage: node tools/readiness/readiness.mjs [answers.yaml] [--report <path>] [--today YYYY-MM-DD] [--root <dir>]
//        exit 0 PASS, 1 FAIL, 2 error (no answers file, YAML that does not parse, invalid slot file, unknown module). An error is never a pass.
//        node tools/readiness/readiness.mjs next|frontier [answers.yaml] [--json]   the next question, or every question askable now
//        node tools/readiness/readiness.mjs init|answer|waive|regen|coverage ...    recording and config commands (tools/readiness/answers.mjs)
// Output: one line `READINESS PASS|FAIL must x/y should x/y waived n blockers n`, then the report unless --report is given.
//        Material under a private root (config/readiness/pack.json) is checked where the folder exists, noted where it does not, and never printed.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import YAML from 'yaml';
import { runCommand } from './answers.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LEVELS = ['must', 'should'];
const SLOT_FIELDS = ['id', 'ask', 'level', 'validate', 'reject_hint', 'writes', 'depends_on'];
const HOME_KINDS = ['check', 'judged', 'human'];

/** @typedef {{id: string, ask: string, level: 'must'|'should', validate: Record<string, any>[], reject_hint: string, writes: {file: string, key: string}|null, depends_on: string[]}} Slot */
/** @typedef {{slot: string, level: string, kind: string, problem: string, ask: string}} Problem */

/** @param {string} s true for a real calendar date written YYYY-MM-DD */
export function isRealDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** @param {any} v */
export const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
/** True when abs is dir or lies under it. @param {string} abs @param {string} dir */
const isInside = (abs, dir) => { const rel = relative(dir, abs); return rel === '' || (rel.split(sep)[0] !== '..' && !isAbsolute(rel)); };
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
 * ctx: {root, limits, privateRoots (absolute dirs, may be empty), other(slotId) -> {ok: boolean, value: any}} (other = another slot's base state, for consistent validators).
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
          const priv = (ctx.privateRoots || []).find((/** @type {string} */ r) => isInside(abs, r));
          if (priv && !existsSync(priv)) { notes.push(`private, not checked here: ${s.path}`); continue; }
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
  refs_resolve: {
    kind: 'valid',
    run: (v, _p, ctx) => {
      if (!Array.isArray(v)) return { problem: 'needs a list' };
      const problems = [];
      const notes = [];
      for (const [i, item] of v.entries()) {
        if (!isObject(item) || !Object.hasOwn(item, 'private_ref')) continue;
        const tag = `item ${i + 1}`;
        if (typeof item.private_ref !== 'string' || !nonEmpty(item.private_ref) || typeof item.key !== 'string' || !nonEmpty(item.key)) { problems.push(`${tag}: a private reference is {private_ref: <path>, key: <top-level key>}`); continue; }
        const abs = resolve(ctx.root, item.private_ref);
        const priv = (ctx.privateRoots || []).find((/** @type {string} */ r) => isInside(abs, r));
        if (!priv) { problems.push(`${tag}: ${item.private_ref} is not a private path`); continue; }
        if (!existsSync(priv)) { notes.push(`private, not checked here: ${item.private_ref}`); continue; }
        if (!existsSync(abs)) { problems.push(`${tag}: ${item.private_ref} does not exist`); continue; }
        let privReal;
        try { privReal = realpathSync(priv); } catch { privReal = priv; }
        if (!isInside(realpathSync(abs), privReal)) { problems.push(`${tag}: ${item.private_ref} is not a private path`); continue; }
        let list;
        // The parse error text can quote file content, so it is never shown.
        try { const doc = JSON.parse(readFileSync(abs, 'utf8')); list = isObject(doc) && Object.hasOwn(doc, item.key) ? doc[item.key] : undefined; } catch { problems.push(`${tag}: ${item.private_ref} is not valid JSON`); continue; }
        if (!Array.isArray(list) || !list.length) { problems.push(`${tag}: ${item.private_ref} has no non-empty list at key ${item.key}`); continue; }
        notes.push(`${item.private_ref} key ${item.key}: ${list.length} item${list.length === 1 ? '' : 's'}`);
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

/** @param {Slot[]} slots @param {{privateRoots?: string[]}} [opts] privateRoots as written in pack.json (relative to the pack root) @returns {string[]} problems */
export function validateSlots(slots, opts = {}) {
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
    if (Object.hasOwn(s, 'writes') && s.writes !== null) {
      if (!(isObject(s.writes) && typeof s.writes.file === 'string' && nonEmpty(s.writes.file) && typeof s.writes.key === 'string' && nonEmpty(s.writes.key))) problems.push(`${tag}: writes must be {file, key} or null`);
      else {
        const abs = resolve('/pack-root', s.writes.file);
        if (isAbsolute(s.writes.file) || !isInside(abs, '/pack-root') || abs === '/pack-root') problems.push(`${tag}: writes.file must be a path inside the pack root`);
        else if ((opts.privateRoots || []).some(r => isInside(abs, resolve('/pack-root', r)))) problems.push(`${tag}: writes.file is under a private root: a private folder is never written`);
        if (s.writes.key.split('.').some((/** @type {string} */ k) => k === '' || k === '__proto__' || k === 'constructor' || k === 'prototype')) problems.push(`${tag}: writes.key must be a dotted key path such as substack.url`);
      }
    }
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
 * @param {Slot[]} slots @param {{root: string, today: string, limits: any, privateRoots?: string[]}} opts
 * Returns the verdict and report fields, plus slots: [{id, level, status: ok|waived|missing|failing|waiting, problem}] in slot order.
 */
export function evaluate(answersDoc, slots, { root, today, limits, privateRoots = [] }) {
  const doc = isObject(answersDoc) ? answersDoc : {};
  const answers = isObject(doc.answers) ? doc.answers : {};
  const waivers = isObject(doc.waivers) ? doc.waivers : {};
  const byId = new Map(slots.map(s => [s.id, s]));
  /** @type {Problem[]} */ const found = [];
  /** @type {string[]} */ const notes = [];
  /** @type {Record<string, boolean>} */ const okById = {};
  /** @type {Record<string, {status: string, problem: string|null}>} */ const st = {};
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
      if (VALIDATORS[name].run(answers[id].value, v[name], { root, limits, privateRoots, other }).problem) { ok = false; break; }
    }
    baseMemo.set(id, ok);
    return ok;
  };
  /** @param {string} id */
  const other = id => ({ ok: baseOk(id), value: hasValue(id) ? answers[id].value : undefined });

  /** @param {Slot|null} s @param {string} id @param {string} kind @param {string} problem */
  const add = (s, id, kind, problem) => found.push({ slot: id, level: s ? s.level : 'must', kind, problem, ask: s ? s.reject_hint : 'Remove it, or add the slot it names.' });
  /** A problem that leaves the slot failing, or waiting when a consistent check waits for another slot. @param {Slot} s @param {string} kind @param {string} problem */
  const fail = (s, kind, problem) => { add(s, s.id, kind, problem); st[s.id] = { status: problem.startsWith('waits for ') ? 'waiting' : 'failing', problem }; };

  for (const id of [...Object.keys(answers), ...Object.keys(waivers)]) {
    if (!byId.has(id) && !found.some(p => p.slot === id && p.problem.startsWith('no slot'))) add(null, id, 'present', 'no slot with this id: an answer or waiver names an unknown slot');
  }

  /** A waiver that stands on its own: a reason, a real review_by that has not passed. @param {string} id */
  const waiverStands = id => { const w = waivers[id]; return Object.hasOwn(waivers, id) && isObject(w) && nonEmpty(w.reason) && typeof w.review_by === 'string' && isRealDate(w.review_by) && w.review_by >= today; };
  /** @type {Map<string, boolean>} */ const waivedMemo = new Map();
  /** Waived for good: the waiver stands and so does one on every slot that lists it in depends_on (SER-A11 card 1). @param {string} id @returns {boolean} */
  const waivedOk = id => {
    if (!waivedMemo.has(id)) waivedMemo.set(id, waiverStands(id) && !hasAnswer(id) && unwaivedDependents(id).length === 0);
    return /** @type {boolean} */ (waivedMemo.get(id));
  };
  /** @param {string} id */
  const hasAnswer = id => isObject(answers[id]) && hasValue(id);
  /** Slots that list `id` in depends_on and are not themselves waived. @param {string} id */
  const unwaivedDependents = id => slots.filter(x => (x.depends_on || []).includes(id) && !waivedOk(x.id)).map(x => x.id);

  for (const s of slots) {
    counts[s.level].total++;
    const a = isObject(answers[s.id]) ? answers[s.id] : null;
    const answered = a !== null && hasValue(s.id);
    const hasWaiver = Object.hasOwn(waivers, s.id);
    if (a !== null && !answered) add(s, s.id, 'present', 'answer has no value');
    if (answered && hasWaiver) { fail(s, 'present', 'has an answer and a waiver: keep one'); continue; }
    if (hasWaiver) {
      const w = waivers[s.id];
      if (!isObject(w) || !nonEmpty(w.reason)) { fail(s, 'present', 'waiver has no reason'); continue; }
      if (typeof w.review_by !== 'string' || !isRealDate(w.review_by)) { fail(s, 'present', 'waiver review_by must be a date like 2027-03-31'); continue; }
      if (w.review_by < today) { fail(s, 'present', `waiver expired on ${w.review_by}: it no longer applies`); continue; }
      const needs = unwaivedDependents(s.id);
      if (needs.length) { fail(s, 'present', `${needs.join(', ')} depend on it; answer it, or waive them first`); continue; }
      waived++;
      st[s.id] = { status: 'waived', problem: null };
      continue;
    }
    if (!answered) {
      if (a === null) { add(s, s.id, 'present', 'not answered'); st[s.id] = { status: 'missing', problem: null }; }
      else st[s.id] = { status: 'failing', problem: 'answer has no value' };
      continue;
    }
    if (!isRealDate(a.said_on)) { fail(s, 'present', 'answer has no said_on date (YYYY-MM-DD)'); continue; }
    // validators in order; the first failure is the problem (one question at a time)
    let failed = false;
    for (const v of s.validate) {
      const name = Object.keys(v)[0];
      const val = VALIDATORS[name];
      const r = val.run(a.value, v[name], { root, limits, privateRoots, other });
      for (const n of r.notes || []) notes.push(`${s.id}: ${n}`);
      if (r.problem) { fail(s, val.kind, r.problem); failed = true; break; }
    }
    if (!failed) { okById[s.id] = true; counts[s.level].ok++; st[s.id] = { status: 'ok', problem: null }; }
  }

  const rank = (/** @type {Problem} */ p) => (p.level === 'should' ? 1 : 0);
  const order = new Map(slots.map((s, i) => [s.id, i]));
  found.sort((x, y) => rank(x) - rank(y) || (order.get(x.slot) ?? 1e9) - (order.get(y.slot) ?? 1e9));
  const blockers = found.filter(p => p.level !== 'should');
  const warnings = found.filter(p => p.level === 'should');
  const perSlot = slots.map(s => ({ id: s.id, level: s.level, status: (st[s.id] || { status: 'missing' }).status, problem: (st[s.id] || { problem: null }).problem }));
  return { verdict: blockers.length ? 'FAIL' : 'PASS', must: counts.must, should: counts.should, waived, blockers, warnings, notes, slots: perSlot };
}

/**
 * Run a slot's own non-consistent validators on a value (what `answer` checks before it writes).
 * @param {Slot} slot @param {any} value @param {{root: string, limits: any, privateRoots?: string[]}} ctx
 * @returns {{problem: string|null, notes: string[]}}
 */
export function checkValue(slot, value, ctx) {
  /** @type {string[]} */ const notes = [];
  for (const v of slot.validate) {
    const name = Object.keys(v)[0];
    if (VALIDATORS[name].kind === 'consistent') continue;
    const r = VALIDATORS[name].run(value, v[name], { privateRoots: [], ...ctx, other: () => ({ ok: false, value: undefined }) });
    notes.push(...(r.notes || []));
    if (r.problem) return { problem: r.problem, notes };
  }
  return { problem: null, notes };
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

// ───────────────────────── pack config and context ─────────────────────────
/**
 * config/readiness/pack.json: private roots, the config files the coverage list reads, and the settings no question asks (not_asked). Absent file = none of these.
 * @param {string} root @returns {{private_roots: string[], config_files: string[], not_asked: {file: string, key?: string, reason: string}[]}}
 */
export function loadPack(root) {
  const file = join(root, 'config/readiness/pack.json');
  if (!existsSync(file)) return { private_roots: [], config_files: [], not_asked: [] };
  let p;
  try { p = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`config/readiness/pack.json: ${/** @type {Error} */ (e).message}`); }
  if (!isObject(p)) throw new Error('config/readiness/pack.json: needs an object');
  /** @param {string} name @param {boolean} glob */
  const list = (name, glob) => {
    const v = p[name] === undefined ? [] : p[name];
    if (!Array.isArray(v) || v.some((/** @type {any} */ x) => typeof x !== 'string' || !x.trim() || isAbsolute(x) || x.split(/[\\/]/).includes('..'))) throw new Error(`config/readiness/pack.json: ${name} must be a list of relative paths inside the pack root`);
    if (v.some((/** @type {string} */ x) => (glob ? x.slice(0, x.lastIndexOf('/') + 1) : x).includes('*'))) throw new Error(`config/readiness/pack.json: ${name}: a * is allowed in the file name only`);
    return v;
  };
  const na = p.not_asked === undefined ? [] : p.not_asked;
  if (!Array.isArray(na)) throw new Error('config/readiness/pack.json: not_asked must be a list of {file, key?, reason}');
  const notAsked = na.map((/** @type {any} */ e, /** @type {number} */ i) => {
    const tag = `config/readiness/pack.json: not_asked item ${i + 1}`;
    if (!isObject(e) || typeof e.file !== 'string' || typeof e.reason !== 'string' || !e.reason.trim() || (e.key !== undefined && (typeof e.key !== 'string' || !e.key.trim()))) throw new Error(`${tag} must be {file, key?, reason} with a reason`);
    if (!e.file.trim() || isAbsolute(e.file) || e.file.split(/[\\/]/).includes('..') || e.file.slice(0, e.file.lastIndexOf('/') + 1).includes('*')) throw new Error(`${tag}: file must be a relative path inside the pack root, with a * in the file name only`);
    return e.key === undefined ? { file: e.file, reason: e.reason } : { file: e.file, key: e.key, reason: e.reason };
  });
  return { private_roots: list('private_roots', false), config_files: list('config_files', true), not_asked: notAsked };
}

/** Read order of the pack: answers file (if any), slots, limits, pack config. Throws on anything unusable. */
export function loadContext(/** @type {string} */ root, /** @type {string|null} */ answersPath, /** @type {{required: boolean, doc?: any}} */ { required, doc: given }) {
  const file = answersPath ? resolve(answersPath) : join(root, 'pack.answers.yaml');
  const present = given === undefined && existsSync(file);
  /** @type {any} */ let doc = given === undefined ? {} : given;
  if (present) {
    try { doc = YAML.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${file}: YAML does not parse (${/** @type {Error} */ (e).message.split('\n')[0]})`); }
    if (!isObject(doc)) throw new Error(`${file}: needs a mapping with pack, modules, answers and waivers`);
  } else if (required && given === undefined) throw new Error('no pack.answers.yaml: the interview writes it (SER-R2/R3)');
  const modules = doc.modules === undefined || doc.modules === null ? [] : doc.modules;
  if (!Array.isArray(modules)) throw new Error(`${file}: modules must be a list`);
  const slots = loadSlots(root, modules);
  const pack = loadPack(root);
  const bad = validateSlots(slots, { privateRoots: pack.private_roots });
  if (bad.length) throw new Error(`invalid slot file:\n  ${bad.slice(0, 10).join('\n  ')}`);
  let limits;
  try { limits = JSON.parse(readFileSync(join(root, 'config/readiness/limits.json'), 'utf8')); } catch (e) { throw new Error(`config/readiness/limits.json: ${/** @type {Error} */ (e).message}`); }
  if (!Number.isInteger(limits.max_calls_per_run) || limits.max_calls_per_run < 1) throw new Error('config/readiness/limits.json: max_calls_per_run must be a positive whole number');
  return { file, present, doc, slots, limits, pack, privateRoots: pack.private_roots.map(r => resolve(root, r)) };
}

/** @param {ReturnType<typeof loadContext>} ctx @param {string} root @param {string} today */
export const evaluateContext = (ctx, root, today) => evaluate(ctx.doc, ctx.slots, { root, today, limits: ctx.limits, privateRoots: ctx.privateRoots });

/**
 * Every slot `next` could offer now: must before should, each in slot-file order; status missing or failing; every depends_on slot ok or waived.
 * @param {ReturnType<typeof evaluate>} r @param {Slot[]} slots
 */
export function frontierOf(r, slots) {
  const st = new Map(r.slots.map(x => [x.id, x]));
  const done = (/** @type {string} */ id) => ['ok', 'waived'].includes(/** @type {any} */ (st.get(id)).status);
  return [...slots.filter(s => s.level === 'must'), ...slots.filter(s => s.level === 'should')]
    .filter(s => ['missing', 'failing'].includes(/** @type {any} */ (st.get(s.id)).status) && s.depends_on.every(done))
    .map(s => ({ id: s.id, level: s.level, ask: s.ask, reject_hint: s.reject_hint, problem: /** @type {any} */ (st.get(s.id)).status === 'failing' ? /** @type {any} */ (st.get(s.id)).problem : null }));
}

/**
 * next / frontier. A listed question = exit 1; nothing to ask = exit 0 when PASS, 1 when FAIL (a blocker no question can fix, such as an answer naming an unknown slot).
 * @param {'next'|'frontier'} sub @param {ReturnType<typeof evaluate>} r @param {Slot[]} slots @param {boolean} json
 * @returns {{code: number, out: string[]}}
 */
export function renderQuestions(sub, r, slots, json) {
  const list = frontierOf(r, slots);
  const shown = sub === 'next' ? list.slice(0, 1) : list;
  const none = r.verdict === 'PASS' ? `${sub === 'next' ? 'NEXT' : 'FRONTIER'} none: PASS` : `${sub === 'next' ? 'NEXT' : 'FRONTIER'} none: FAIL, no question can clear it (blockers: ${[...new Set(r.blockers.map(b => b.slot))].join(', ')})`;
  const code = shown.length || r.verdict !== 'PASS' ? 1 : 0;
  if (json) return { code, out: [JSON.stringify(sub === 'next' ? { next: shown[0] ?? null, verdict: r.verdict } : shown, null, 2)] };
  if (!shown.length) return { code, out: [none] };
  /** @type {string[]} */ const out = [];
  for (const q of shown) {
    out.push(sub === 'next' ? `NEXT ${q.id} (${q.level})` : `FRONTIER ${q.id} (${q.level})`, q.ask);
    if (q.problem) out.push(`PROBLEM ${q.problem}`, `HINT ${q.reject_hint}`);
  }
  return { code, out };
}

// ───────────────────────── CLI ─────────────────────────
export const SUBCOMMANDS = ['next', 'frontier', 'init', 'answer', 'waive', 'unwaive', 'regen', 'coverage'];
const BOOL_OPTS = ['json', 'check', 'write', 'strict'];
const VALUE_OPTS = ['today', 'root', 'pack', 'modules', 'value', 'words', 'said-on', 'source', 'reason', 'review-by'];

/** @param {string[]} argv */
function parseSub(argv) {
  /** @type {{positional: string[], opts: Record<string, string>, flags: Set<string>}} */
  const out = { positional: [], opts: {}, flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (!t.startsWith('--')) { out.positional.push(t); continue; }
    const name = t.slice(2);
    if (BOOL_OPTS.includes(name)) out.flags.add(name);
    else if (VALUE_OPTS.includes(name)) {
      if (i + 1 >= argv.length) throw new Error(`--${name} needs a value`);
      out.opts[name] = argv[++i];
    } else throw new Error(`unknown option ${t}`);
  }
  return out;
}

/** @param {string} sub @param {string[]} argv */
async function mainSub(sub, argv) {
  const p = parseSub(argv);
  const root = p.opts.root ? resolve(p.opts.root) : REPO_ROOT;
  const today = p.opts.today ?? new Date().toISOString().slice(0, 10);
  if (!isRealDate(today)) throw new Error(`--today must be a date like 2026-12-17, got "${today}"`);
  const wantsSlot = sub === 'answer' || sub === 'waive' || sub === 'unwaive';
  if (p.positional.length > (wantsSlot ? 1 : sub === 'init' ? 0 : 1)) throw new Error(`unexpected argument ${p.positional[wantsSlot ? 1 : 0]}`);
  if (wantsSlot && p.positional.length !== 1) throw new Error(`${sub} needs a slot id`);
  /** @type {{code: number, out: string[]}} */ let res;
  if (sub === 'next' || sub === 'frontier') {
    const ctx = loadContext(root, p.positional[0] ?? null, { required: false });
    res = renderQuestions(sub, evaluateContext(ctx, root, today), ctx.slots, p.flags.has('json'));
  } else {
    // answers.mjs is a sibling that receives the evaluator's helpers as an argument, so it never imports this file (no cycle).
    res = runCommand(sub, { root, today, positional: p.positional, opts: p.opts, flags: p.flags }, { loadContext, evaluateContext, checkValue, isRealDate, isObject });
  }
  for (const line of res.out) console.log(line);
  process.exit(res.code);
}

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
  const ctx = loadContext(args.root, args.answers, { required: true });
  const result = evaluateContext(ctx, args.root, args.today);
  const report = renderReport(result, typeof ctx.doc.pack === 'string' && ctx.doc.pack ? ctx.doc.pack : '(unnamed pack)');
  console.log(summaryLine(result));
  if (args.report) {
    mkdirSync(dirname(resolve(args.report)), { recursive: true });
    writeFileSync(args.report, report);
  } else console.log(report);
  process.exit(result.verdict === 'PASS' ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fail = (/** @type {unknown} */ e) => { console.error(`READINESS ERROR ${/** @type {Error} */ (e).message}`); process.exit(2); };
  const first = process.argv[2];
  if (SUBCOMMANDS.includes(first)) mainSub(first, process.argv.slice(3)).catch(fail);
  else { try { main(); } catch (e) { fail(e); } }
}
