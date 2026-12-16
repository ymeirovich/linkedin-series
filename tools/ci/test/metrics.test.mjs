// @ts-check
// Purpose: unit tests for tools/metrics/metrics.mjs (metric maths, unsettled reasons, config-only metrics, records, summary rows).
// Usage: node --test tools/ci/test/
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeMetrics, loadMetricDefs, metricsRecord, summaryRows, validateMetricDefs, validateMetricsRecord } from '../../metrics/metrics.mjs';

const REPO = join(fileURLToPath(import.meta.url), '..', '..', '..', '..');
const defs = loadMetricDefs(REPO);
const COUNTS = { impressions: 2000, members_reached: 1500, reactions: 80, comments: 20, reposts: 10, saves: 30, sends: 10, followers: 500 };
const SOURCE = { file: 'private/metrics/inbox/export.xlsx', sha256: 'ab'.repeat(32), range: '2026-08-29..2026-09-26' };

test('the shipped config/metrics.json is valid', () => {
  assert.deepEqual(validateMetricDefs(defs), []);
});

test('(a) each metric matches a hand-worked example', () => {
  const { values, unsettled } = computeMetrics(COUNTS, defs);
  assert.equal(values.engagement_rate, 0.055); // (80 + 20 + 10) / 2000
  assert.equal(values.comment_ratio, 0.25);    // 20 / 80
  assert.equal(values.reach_multiple, 4);      // 2000 / 500
  assert.equal(values.save_rate, 0.015);       // 30 / 2000
  assert.equal(values.send_rate, 0.005);       // 10 / 2000
  assert.deepEqual(unsettled, []);
  assert.equal(computeMetrics({ ...COUNTS, impressions: 3, reactions: 1, comments: 0, reposts: 0 }, defs).values.engagement_rate, 0.3333); // 1/3 to 4 places
});

test('(b) an absent or null count is missing_reference, never a guess', () => {
  const { impressions, ...noImpressions } = COUNTS;
  const r = computeMetrics(noImpressions, defs);
  assert.equal(r.values.engagement_rate, null);
  assert.equal(r.values.comment_ratio, 0.25);
  const u = r.unsettled.find(x => x.metric === 'engagement_rate');
  assert.equal(u?.reason, 'missing_reference');
  assert.ok(u?.inputs.includes('impressions'));
  assert.equal(computeMetrics({ ...COUNTS, followers: null }, defs).unsettled.find(x => x.metric === 'reach_multiple')?.reason, 'missing_reference');
});

test('(b) zero impressions, a negative count and a fractional count are invalid_input', () => {
  const zero = computeMetrics({ ...COUNTS, impressions: 0 }, defs);
  assert.equal(zero.values.engagement_rate, null);
  assert.equal(zero.unsettled.find(x => x.metric === 'engagement_rate')?.reason, 'invalid_input');
  const neg = computeMetrics({ ...COUNTS, comments: -1 }, defs);
  assert.equal(neg.values.comment_ratio, null);
  assert.equal(neg.unsettled.find(x => x.metric === 'comment_ratio')?.reason, 'invalid_input');
  const frac = computeMetrics({ ...COUNTS, saves: 2.5 }, defs);
  assert.equal(frac.values.save_rate, null);
  assert.equal(frac.unsettled.find(x => x.metric === 'save_rate')?.reason, 'invalid_input');
});

/** Every file path under dir, relative, sorted. @param {string} dir @returns {string[]} */
const listFiles = dir => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name)).sort();

test('(c) a new metric needs config only: repost_rate is added in a temp root and no file under tools/ is written', () => {
  const root = mkdtempSync(join(tmpdir(), 'metrics-'));
  mkdirSync(join(root, 'config'));
  cpSync(join(REPO, 'config/metrics.json'), join(root, 'config/metrics.json'));
  const toolsBefore = listFiles(join(REPO, 'tools')).map(f => `${f}:${readFileSync(f).length}`);
  const doc = JSON.parse(readFileSync(join(root, 'config/metrics.json'), 'utf8'));
  doc.metrics.repost_rate = { num: ['reposts'], den: ['impressions'], description: 'Reposts per impression' };
  writeFileSync(join(root, 'config/metrics.json'), JSON.stringify(doc));
  const extended = loadMetricDefs(root);
  assert.deepEqual(validateMetricDefs(extended), []);
  assert.equal(computeMetrics(COUNTS, extended).values.repost_rate, 0.005); // 10 / 2000
  assert.deepEqual(listFiles(join(REPO, 'tools')).map(f => `${f}:${readFileSync(f).length}`), toolsBefore);
});

test('(d) validateMetricDefs rejects an undeclared count and an empty list', () => {
  const bad = { counts: ['impressions'], metrics: { x: { num: ['likes'], den: ['impressions'] }, y: { num: [], den: ['impressions'] } } };
  const problems = validateMetricDefs(bad);
  assert.ok(problems.some(p => p.includes('(x)') && p.includes('"likes"')));
  assert.ok(problems.some(p => p.includes('(y)') && p.includes('non-empty')));
});

test('(e) metricsRecord then validateMetricsRecord round-trips; a tampered value or unknown count is caught', () => {
  const rec = metricsRecord({ slug: 'wk-01', counts: COUNTS, source: SOURCE, measuredOn: '2026-12-16' }, defs);
  assert.deepEqual(Object.keys(rec), ['slug', 'measured_on', 'source', 'counts', 'values', 'unsettled']);
  assert.deepEqual(validateMetricsRecord(rec, defs), []);
  assert.deepEqual(validateMetricsRecord(JSON.parse(JSON.stringify(rec)), defs), []);
  assert.ok(validateMetricsRecord({ ...rec, values: { ...rec.values, engagement_rate: 0.9 } }, defs).some(p => p.includes('engagement_rate')));
  assert.ok(validateMetricsRecord({ ...rec, counts: { ...COUNTS, likes: 3 } }, defs).some(p => p.includes('unknown count "likes"')));
  assert.ok(validateMetricsRecord({ ...rec, measured_on: '2026-13-01' }, defs).some(p => p.includes('measured_on')));
});

test('(f) summaryRows joins the post, leaves null cells empty and adds no rank field', () => {
  const posts = [{ slug: 'wk-01', published_at: '2026-08-29', format: 'article-video', post_type: 'teach', link_placement: 'post-end', opener: null }];
  const full = metricsRecord({ slug: 'wk-01', counts: COUNTS, source: SOURCE, measuredOn: '2026-12-16' }, defs);
  const { followers, ...partial } = COUNTS;
  const part = metricsRecord({ slug: 'wk-01', counts: partial, source: SOURCE, measuredOn: '2026-12-16' }, defs);
  const [a, b] = summaryRows([full, part], posts, defs);
  assert.equal(a.post_type, 'teach');
  assert.equal(a.opener, '');
  assert.equal(a.engagement_rate, 0.055);
  assert.equal(a.reach_multiple, 4);
  assert.equal(b.reach_multiple, '');
  assert.equal(b.impressions, 2000);
  assert.deepEqual(Object.keys(a).slice(-3), defs.summaryMetrics);
  assert.ok(![a, b].some(r => Object.keys(r).some(k => /rank|best|top|winner/i.test(k))));
});
