// @ts-check
// Purpose: unit tests for tools/metrics/metrics.mjs (metric maths, unsettled reasons, config-only metrics, records, summary rows).
// Usage: node --test tools/ci/test/
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { deflateRawSync } from 'node:zlib';
import { isoDate, matchPost, normalizeUrl, parseExport, readRows } from '../../metrics/import-analytics.mjs';
import { computeMetrics, loadMetricDefs, metricsRecord, summaryRows, validateMetricDefs, validateMetricsRecord } from '../../metrics/metrics.mjs';

const REPO = join(fileURLToPath(import.meta.url), '..', '..', '..', '..');
const defs = loadMetricDefs(REPO);
const COUNTS = { impressions: 2000, members_reached: 1500, reactions: 80, comments: 20, reposts: 10, saves: 30, sends: 10, followers: 500, link_engagements: 40 };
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
  assert.equal(values.link_click_rate, 0.02);  // 40 / 2000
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
  assert.deepEqual(Object.keys(a).slice(-defs.summaryMetrics.length), defs.summaryMetrics);
  assert.ok(![a, b].some(r => Object.keys(r).some(k => /rank|best|top|winner/i.test(k))));
});

// ---- SER-M1b: the analytics export reader (synthetic workbooks only, never the real export) ----------------------

const IMPORTER = join(REPO, 'tools/metrics/import-analytics.mjs');
const LAYOUT = JSON.parse(readFileSync(join(REPO, 'config/analytics-exports.json'), 'utf8')).layouts['linkedin-single-post'];
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (/** @type {Buffer} */ b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** A minimal zip writer. @param {[string, string, 'stored'|'deflate'][]} entries @returns {Buffer} */
function zip(entries) {
  const locals = [], central = [];
  let offset = 0;
  for (const [name, text, how] of entries) {
    const raw = Buffer.from(text), data = how === 'deflate' ? deflateRawSync(raw) : raw, nm = Buffer.from(name);
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(how === 'deflate' ? 8 : 0, 8);
    head.writeUInt32LE(crc32(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(nm.length, 26);
    const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(how === 'deflate' ? 8 : 0, 10);
    cd.writeUInt32LE(crc32(raw), 16); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(raw.length, 24); cd.writeUInt16LE(nm.length, 28); cd.writeUInt32LE(offset, 42);
    locals.push(head, nm, data); central.push(cd, nm);
    offset += 30 + nm.length + data.length;
  }
  const cdBuf = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, end]);
}

const esc = (/** @type {string} */ s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** @param {(string[]|null)[]} rows label and value per row; null is an empty row @param {string} [sheet] */
function xlsx(rows, sheet = 'Post analytics') {
  /** @type {string[]} */ const strings = [];
  const si = (/** @type {string} */ t) => { let i = strings.indexOf(t); if (i < 0) i = strings.push(t) - 1; return i; };
  const sheetData = rows.map((r, i) => r === null ? `<row r="${i + 1}"/>`
    : `<row r="${i + 1}">${r.map((t, c) => `<c r="${'ABC'[c]}${i + 1}" t="s"><v>${si(t)}</v></c>`).join('')}</row>`).join('');
  return zip([
    ['xl/workbook.xml', `<workbook xmlns:r="x"><sheets><sheet name="${sheet}" sheetId="1" r:id="rId7"/></sheets></workbook>`, 'deflate'],
    ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId7" Type="t" Target="worksheets/sheet1.xml"/></Relationships>', 'stored'],
    ['xl/sharedStrings.xml', `<sst>${strings.map(t => `<si><t>${esc(t)}</t></si>`).join('')}</sst>`, 'deflate'],
    ['xl/worksheets/sheet1.xml', `<worksheet><sheetData>${sheetData}</sheetData></worksheet>`, 'deflate'],
  ]);
}

const POST_URL = 'https://www.linkedin.com/posts/someone_slug-share-123-AbCd';
/** @param {{url?: string, social?: string, comments?: string, extra?: string[][]}} [o] */
const exportRows = (o = {}) => [
  ['Post URL', o.url ?? POST_URL], ['Post Date', '8/29/2026'], ['Post Publish Time', '8:07 PM'], null,
  ['Discovery'], ['Impressions', '1,285'], ['Members reached', '158'],
  ['Profile activity'], ['Profile viewers from this post', '3'], ['Followers gained from this post', '0'],
  ['Engagement'], ['Social engagements', o.social ?? '3'], ['Reactions', '2'], [o.comments ?? 'Comments', '1'], ['Reposts', '0'],
  ['Saves', '0'], ['Sends on LinkedIn', '0'], ['Link engagements', '0'], ['Premium custom button engagements', '0'], null,
  ['Post viewer demographics'], ['Category', 'Value', '%'], ['Company', 'Zorblax Industries', '12%'], ...(o.extra || []),
];

/** A temp root with the shipped config and posts.json. @param {{posts?: any[], layouts?: any}} [o] */
function makeRoot(o = {}) {
  const root = mkdtempSync(join(tmpdir(), 'import-'));
  mkdirSync(join(root, 'config'));
  cpSync(join(REPO, 'config/formats'), join(root, 'config/formats'), { recursive: true });
  cpSync(join(REPO, 'config/metrics.json'), join(root, 'config/metrics.json'));
  writeFileSync(join(root, 'config/analytics-exports.json'), JSON.stringify(o.layouts || { layouts: { 'linkedin-single-post': LAYOUT } }));
  const posts = o.posts || [{ slug: 'wk-01', status: 'published', published_at: '2026-08-29', post_url: `${POST_URL}/`, post_type: 'teach', link_placement: 'post-end', opener: null }];
  writeFileSync(join(root, 'config/posts.json'), JSON.stringify({ posts }));
  return root;
}
/** @param {string} root @param {Buffer} book @param {string[]} [flags] */
function runImport(root, book, flags = []) {
  const file = join(root, 'export.xlsx');
  writeFileSync(file, book);
  const r = spawnSync(process.execPath, [IMPORTER, file, '--root', root, ...flags], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test('import (a) labels map to counts, commas go, a section heading is skipped, an unlisted label is named', () => {
  const r = parseExport(xlsx(exportRows()), LAYOUT);
  assert.deepEqual(r.counts, { impressions: 1285, members_reached: 158, reactions: 2, comments: 1, reposts: 0, saves: 0, sends: 0, link_engagements: 0, profile_viewers: 3, followers_gained: 0 });
  assert.deepEqual(r.identity, { post_url: POST_URL, post_date: '2026-08-29' });
  assert.deepEqual(r.ignored, ['Post Publish Time', 'Premium custom button engagements']);
  assert.equal(isoDate('1/5/2026'), '2026-01-05');
  assert.equal(isoDate('2/30/2026'), null);
  assert.equal(parseExport(xlsx(exportRows()), { ...LAYOUT, counts: { ...LAYOUT.counts, Saves: 'saves' } }).counts.saves, 0);
  assert.equal(parseExport(xlsx([['Post URL', POST_URL], ['Impressions', 'about 300']]), LAYOUT).counts.impressions, 'about 300'); // non-integer: left for computeMetrics
  assert.equal(readRows(xlsx(exportRows()), LAYOUT).length > 10, true); // stored and deflated entries both read
  assert.throws(() => readRows(xlsx(exportRows(), 'Other'), LAYOUT), /no sheet named "Post analytics"/);
});

test('import (b) a company-like value after stopAt is in no parse result, printed record or written file', () => {
  const book = xlsx(exportRows({ extra: [['Job title', 'Quokka Wrangler', '5%']] }));
  assert.ok(!JSON.stringify(parseExport(book, LAYOUT)).includes('Zorblax'));
  assert.ok(!readRows(book, LAYOUT).some(r => /Zorblax|Quokka|Category/.test(`${r.label}${r.value}`)));
  const root = makeRoot();
  const dry = runImport(root, book);
  assert.equal(dry.code, 0);
  const wrote = runImport(root, book, ['--write']);
  assert.equal(wrote.code, 0);
  const everything = [dry.out, dry.err, wrote.out, wrote.err, ...listFiles(join(root, 'private/metrics')).map(f => readFileSync(f, 'utf8'))].join('\n');
  assert.ok(!/Zorblax|Quokka|Category/.test(everything));
});

test('import (c) the URL matches with and without trailing slash and query; no match and ambiguity exit 2 and write nothing', () => {
  assert.equal(normalizeUrl(`${POST_URL}/?utm_source=share#x`), POST_URL);
  const posts = [{ slug: 'a', post_url: `${POST_URL}/` }, { slug: 'b', post_url: 'https://www.linkedin.com/posts/other' }];
  for (const url of [POST_URL, `${POST_URL}/`, `${POST_URL}?utm=1`, `${POST_URL}/?utm=1`]) assert.equal(/** @type {any} */ (matchPost({ post_url: url }, posts)).post.slug, 'a');
  const root = makeRoot();
  assert.equal(runImport(root, xlsx(exportRows({ url: `${POST_URL}?utm=1` })), ['--write']).code, 0);
  const none = makeRoot();
  const r = runImport(none, xlsx(exportRows({ url: 'https://www.linkedin.com/posts/nobody/?q=1' })), ['--write']);
  assert.equal(r.code, 2);
  assert.match(r.out, /"unsettled": "no_match"/);
  assert.match(r.out, /https:\/\/www\.linkedin\.com\/posts\/nobody"/);
  assert.ok(!existsSync(join(none, 'private')));
  const twice = makeRoot({ posts: [{ slug: 'a', post_url: POST_URL }, { slug: 'b', post_url: `${POST_URL}/` }] });
  const amb = runImport(twice, xlsx(exportRows()), ['--write']);
  assert.equal(amb.code, 2);
  assert.match(amb.out, /"unsettled": "ambiguous"/);
  assert.ok(!existsSync(join(twice, 'private')));
});

test('import (d) a cross-check mismatch is reported', () => {
  assert.equal(parseExport(xlsx(exportRows()), LAYOUT).crossChecks[0].status, 'pass');
  const bad = parseExport(xlsx(exportRows({ social: '5' })), LAYOUT).crossChecks[0];
  assert.deepEqual(bad, { label: 'Social engagements', export: 5, sum: 3, status: 'mismatch' });
  const r = runImport(makeRoot(), xlsx(exportRows({ social: '5' })));
  assert.match(r.out, /cross-check \\"Social engagements\\": mismatch/);
});

test('import (e) --write outside private/metrics/ is refused and nothing is written', () => {
  const root = makeRoot({ posts: [{ slug: '../escape', post_url: POST_URL }] });
  const r = runImport(root, xlsx(exportRows()), ['--write']);
  assert.equal(r.code, 1);
  assert.match(r.err, /refusing to write outside private\/metrics\//);
  assert.ok(!existsSync(join(root, 'private')));
});

test('import (f) a changed layout needs config only: a renamed Comments label still maps', () => {
  const root = makeRoot();
  const doc = JSON.parse(readFileSync(join(root, 'config/analytics-exports.json'), 'utf8'));
  const layout = doc.layouts['linkedin-single-post'];
  layout.counts = Object.fromEntries(Object.entries(layout.counts).map(([k, v]) => [v === 'comments' ? 'Replies' : k, v]));
  writeFileSync(join(root, 'config/analytics-exports.json'), JSON.stringify(doc));
  const toolsBefore = listFiles(join(REPO, 'tools')).map(f => `${f}:${readFileSync(f).length}`);
  const r = runImport(root, xlsx(exportRows({ comments: 'Replies' })));
  assert.equal(r.code, 0);
  assert.equal(JSON.parse(r.out).record.counts.comments, 1);
  assert.deepEqual(listFiles(join(REPO, 'tools')).map(f => `${f}:${readFileSync(f).length}`), toolsBefore);
});

test('import --write writes one record with only the known keys, and a summary with the no-comparison header', () => {
  const root = makeRoot();
  const r = runImport(root, xlsx(exportRows()), ['--write']);
  assert.equal(r.code, 0);
  const rec = JSON.parse(readFileSync(join(root, 'private/metrics/wk-01.json'), 'utf8'));
  assert.deepEqual(Object.keys(rec), ['slug', 'measured_on', 'source', 'counts', 'values', 'unsettled', 'cross_checks']);
  assert.deepEqual(Object.keys(rec.source), ['file', 'sha256', 'range']);
  assert.equal(rec.source.range, '2026-08-29');
  assert.equal(rec.values.engagement_rate, 0.0023); // 3 / 1285
  assert.deepEqual(rec.unsettled, [{ metric: 'reach_multiple', reason: 'missing_reference', inputs: ['impressions', 'followers'] }]);
  assert.deepEqual(validateMetricsRecord(rec, defs), []);
  const md = readFileSync(join(root, 'private/metrics/summary.md'), 'utf8');
  assert.ok(md.startsWith('No comparison until 8 posts are out (card 2)'));
  assert.equal(md.trim().split('\n').length, 5); // header, blank, table head, rule, one row
  assert.match(md, /\| wk-01 \| 2026-08-29 \| article \| teach \| post-end \|/);
});

test('import (g) summaryRows shows the resolved format, article, for a post without format', () => {
  const posts = [{ slug: 'wk-01', published_at: '2026-08-29', post_type: 'teach', link_placement: 'post-end' }];
  const [row] = summaryRows([metricsRecord({ slug: 'wk-01', counts: COUNTS, source: SOURCE, measuredOn: '2026-12-16' }, defs)], posts, defs);
  assert.equal(row.format, 'article');
  assert.equal(summaryRows([metricsRecord({ slug: 'wk-01', counts: COUNTS, source: SOURCE, measuredOn: '2026-12-16' }, defs)], [{ ...posts[0], format: 'linkedin-only' }], defs)[0].format, 'linkedin-only');
});
