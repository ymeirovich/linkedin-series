// @ts-check
// Purpose: compute post-result metrics from the definitions in config/metrics.json; build and check metrics records.
// Usage: imported by the results tools (SER-M1b). Pure functions: no file writes, no network.
// Output: none (library).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatOf } from '../ci/lib.mjs';

/** @typedef {{num: string[], den: string[], description?: string}} MetricDef */
/** @typedef {{counts: string[], summaryMetrics?: string[], metrics: Record<string, MetricDef>}} MetricDefs */
/** @typedef {{metric: string, reason: 'missing_reference'|'invalid_input', inputs: string[]}} Unsettled */
/** @typedef {{file: string, sha256: string, range: string}} Source */
/** @typedef {{slug: string, measured_on: string, source: Source, counts: Record<string, number|null>, values: Record<string, number|null>, unsettled: Unsettled[]}} MetricsRecord */

/** @param {string} root @returns {MetricDefs} */
export function loadMetricDefs(root) {
  return JSON.parse(readFileSync(join(root, 'config/metrics.json'), 'utf8'));
}

/** @param {any} defs @returns {string[]} problems */
export function validateMetricDefs(defs) {
  const problems = [];
  if (!defs || !Array.isArray(defs.counts) || !defs.metrics || typeof defs.metrics !== 'object') return ['config/metrics.json: needs "counts" (list) and "metrics" (object)'];
  for (const [name, m] of Object.entries(defs.metrics)) {
    for (const side of ['num', 'den']) {
      const list = /** @type {any} */ (m)?.[side];
      if (!Array.isArray(list) || list.length === 0) { problems.push(`config/metrics.json (${name}): ${side} must be a non-empty list`); continue; }
      for (const c of list) if (!defs.counts.includes(c)) problems.push(`config/metrics.json (${name}): ${side} names "${c}", which is not a declared count`);
    }
  }
  return problems;
}

const round4 = (/** @type {number} */ n) => Math.round(n * 1e4) / 1e4;

/**
 * Each metric is null when an input count is absent or null (missing_reference), or when a count is negative or not an
 * integer, or the denominator sums to 0 (invalid_input). A missing count is never guessed. Values round to 4 places.
 * @param {Record<string, number|null|undefined>} counts @param {MetricDefs} defs
 * @returns {{values: Record<string, number|null>, unsettled: Unsettled[]}}
 */
export function computeMetrics(counts, defs) {
  /** @type {Record<string, number|null>} */ const values = {};
  /** @type {Unsettled[]} */ const unsettled = [];
  for (const [metric, def] of Object.entries(defs.metrics)) {
    const inputs = [...new Set([...def.num, ...def.den])];
    const vals = inputs.map(c => counts[c]);
    const fail = (/** @type {'missing_reference'|'invalid_input'} */ reason) => { values[metric] = null; unsettled.push({ metric, reason, inputs }); };
    if (vals.some(v => v === undefined || v === null)) { fail('missing_reference'); continue; }
    if (vals.some(v => typeof v !== 'number' || !Number.isInteger(v) || v < 0)) { fail('invalid_input'); continue; }
    const sum = (/** @type {string[]} */ names) => names.reduce((t, c) => t + /** @type {number} */ (counts[c]), 0);
    const den = sum(def.den);
    if (den === 0) { fail('invalid_input'); continue; }
    values[metric] = round4(sum(def.num) / den);
  }
  return { values, unsettled };
}

/**
 * The record SER-M1b writes for one post.
 * @param {{slug: string, counts: Record<string, number|null>, source: Source, measuredOn: string}} input @param {MetricDefs} defs
 * @returns {MetricsRecord}
 */
export function metricsRecord({ slug, counts, source, measuredOn }, defs) {
  const { values, unsettled } = computeMetrics(counts, defs);
  return { slug, measured_on: measuredOn, source, counts, values, unsettled };
}

/** @param {string} s */
function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** @param {MetricsRecord} record @param {MetricDefs} defs @returns {string[]} problems */
export function validateMetricsRecord(record, defs) {
  const problems = [];
  const tag = `metrics record (${record && record.slug})`;
  if (!record || typeof record.slug !== 'string' || !record.slug) return [`${tag}: no slug`];
  if (typeof record.measured_on !== 'string' || !isRealDate(record.measured_on)) problems.push(`${tag}: measured_on must be a date like 2026-12-16`);
  const src = record.source;
  if (!src || typeof src.file !== 'string' || typeof src.sha256 !== 'string' || typeof src.range !== 'string') problems.push(`${tag}: source needs file, sha256 and range`);
  const counts = record.counts || {};
  for (const c of Object.keys(counts)) if (!defs.counts.includes(c)) problems.push(`${tag}: unknown count "${c}"`);
  const expected = computeMetrics(counts, defs);
  for (const [m, v] of Object.entries(expected.values)) {
    if (!record.values || record.values[m] !== v) problems.push(`${tag}: ${m} is ${record.values ? record.values[m] : undefined}, computeMetrics gives ${v}`);
  }
  for (const m of Object.keys(record.values || {})) if (!(m in expected.values)) problems.push(`${tag}: value for unknown metric "${m}"`);
  if (JSON.stringify(record.unsettled) !== JSON.stringify(expected.unsettled)) problems.push(`${tag}: unsettled disagrees with computeMetrics`);
  return problems;
}

/** Post fields and the impressions count come first; the metric columns are defs.summaryMetrics (config/metrics.json). */
const SUMMARY_LEAD = ['slug', 'published_at', 'format', 'post_type', 'link_placement', 'opener', 'impressions'];

/**
 * One row per record joined to its post by slug. Empty string for a null or absent value. No ranking, no conclusion.
 * The format column is the resolved format: a post without `format` shows the vocabulary's default.
 * @param {MetricsRecord[]} records @param {any[]} posts @param {MetricDefs} defs @param {import('../ci/lib.mjs').Vocabulary} [vocab] @returns {Record<string, string|number>[]}
 */
export function summaryRows(records, posts, defs, vocab) {
  const columns = [...SUMMARY_LEAD, ...(defs.summaryMetrics || [])];
  const cell = (/** @type {any} */ v) => (v === null || v === undefined ? '' : v);
  return records.map(r => {
    const p = posts.find(x => x.slug === r.slug) || {};
    const src = { ...p, ...r.counts, ...r.values, slug: r.slug, ...(p.slug ? { format: formatOf(p, vocab) } : {}) };
    return Object.fromEntries(columns.map(k => [k, cell(/** @type {any} */ (src)[k])]));
  });
}
