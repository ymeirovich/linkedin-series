// @ts-check
// Purpose: read LinkedIn's single-post analytics export (.xlsx) into private/metrics/<slug>.json; node built-ins only.
// Usage: node tools/metrics/import-analytics.mjs <export.xlsx> [--layout linkedin-single-post] [--write] [--root <dir>]
//   Without --write: print the record. With --write: write private/metrics/<slug>.json and regenerate private/metrics/summary.md.
//   The layout (sheet, columns, labels, stopAt) lives in config/analytics-exports.json. Rows at or after `stopAt`
//   (viewer demographics) are never read, printed or written.
// Output: a JSON report on stdout. Exit 0 ok · 1 refused or unreadable · 2 post not matched (unsettled: no_match | ambiguous).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { loadPosts, loadVocabulary } from '../ci/lib.mjs';
import { loadMetricDefs, metricsRecord, summaryRows, validateMetricDefs } from './metrics.mjs';

/**
 * @typedef {{sheet: string, labelColumn: string, valueColumn: string, identity: {post_url: string, post_date: string},
 *   counts: Record<string, string>, crossCheck?: Record<string, string[]>, stopAt: string}} Layout
 * @typedef {{label: string, value: string}} Row
 * @typedef {{label: string, export: number|null, sum: number|null, status: 'pass'|'mismatch'|'absent'|'invalid'}} CrossCheck
 */

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// ---- zip ----------------------------------------------------------------------------------------------------------

/** Entry name -> lazy reader, from the zip's central directory. @param {Buffer} buf @returns {Map<string, () => Buffer>} */
export function zipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip file (no end-of-central-directory record)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  /** @type {Map<string, () => Buffer>} */ const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('corrupt zip central directory');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries.set(name, () => {
      if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error(`corrupt zip entry ${name}`);
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + csize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      throw new Error(`zip entry ${name}: unsupported compression method ${method}`);
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// ---- xlsx ---------------------------------------------------------------------------------------------------------

/** @param {string} s */
const unescapeXml = s => s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : /** @type {any} */ ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e]);

/** Text of the <t> runs in an <si> or <is> fragment, phonetic runs excluded. @param {string} xml */
const textOf = xml => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map(m => unescapeXml(m[1] || '')).join('');

/** @param {string} tag @param {string} name */
const attr = (tag, name) => { const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag); return m ? unescapeXml(m[1]) : undefined; };

/** Entry path of the sheet called `name`, through xl/workbook.xml and its rels. @param {Map<string, () => Buffer>} zip @param {string} name */
function sheetPath(zip, name) {
  const wb = zip.get('xl/workbook.xml'), rels = zip.get('xl/_rels/workbook.xml.rels');
  if (!wb || !rels) throw new Error('not an xlsx workbook (no xl/workbook.xml or its rels)');
  const sheets = [...wb().toString('utf8').matchAll(/<sheet\b[^>]*>/g)].map(m => m[0]);
  const tag = sheets.find(t => attr(t, 'name') === name);
  if (!tag) throw new Error(`no sheet named "${name}" (the workbook has ${sheets.length} sheet${sheets.length === 1 ? '' : 's'})`);
  const rid = attr(tag, 'r:id');
  const rel = [...rels().toString('utf8').matchAll(/<Relationship\b[^>]*>/g)].map(m => m[0]).find(t => attr(t, 'Id') === rid);
  const target = rel && attr(rel, 'Target');
  if (!target) throw new Error(`sheet "${name}" has no relationship ${rid}`);
  return target.startsWith('/') ? target.slice(1) : `xl/${target}`;
}

/**
 * The two configured columns of a sheet as rows, in order, stopping before the row whose label is `layout.stopAt`.
 * Shared strings stay raw and are decoded only when a cell above the stop row uses them.
 * @param {Buffer} buf @param {Pick<Layout, 'sheet'|'labelColumn'|'valueColumn'|'stopAt'>} layout @returns {Row[]}
 */
export function readRows(buf, layout) {
  const zip = zipEntries(buf);
  const sheetFile = zip.get(sheetPath(zip, layout.sheet));
  if (!sheetFile) throw new Error(`sheet "${layout.sheet}" points at a missing part`);
  const sst = zip.get('xl/sharedStrings.xml');
  const rawStrings = sst ? [...sst().toString('utf8').matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(m => m[1] || '') : [];
  const xml = sheetFile().toString('utf8');
  /** @param {string} attrs @param {string} body */
  const cellText = (attrs, body) => {
    const t = attr(attrs, 't');
    if (t === 'inlineStr') return textOf(body).trim();
    const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
    if (!v) return '';
    return (t === 's' ? textOf(rawStrings[Number(v[1])] ?? '') : unescapeXml(v[1])).trim();
  };
  /** @type {Row[]} */ const rows = [];
  for (const rowMatch of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    /** @type {Record<string, string>} */ const cols = {};
    for (const c of (rowMatch[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const col = /^[A-Z]+/.exec(attr(c[1], 'r') || '')?.[0];
      if (col === layout.labelColumn || col === layout.valueColumn) cols[col] = cellText(c[1], c[2] || '');
    }
    const label = cols[layout.labelColumn] || '';
    if (label === layout.stopAt) break;
    if (label) rows.push({ label, value: cols[layout.valueColumn] || '' });
  }
  return rows;
}

// ---- parse and match ----------------------------------------------------------------------------------------------

/** `M/D/YYYY` -> `YYYY-MM-DD`, or null. @param {string} s */
export function isoDate(s) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

/** An integer count as text ("1,234") -> number; anything else stays as it is, for computeMetrics to call invalid_input. @param {string} s */
const toCount = s => (/^\d{1,3}(,\d{3})*$|^\d+$/.test(s) ? Number(s.replace(/,/g, '')) : s);

/**
 * @param {Buffer | string} file the export, as bytes or a path @param {Layout} layout
 * @returns {{identity: {post_url: string|null, post_date: string|null}, counts: Record<string, number|string|null>, ignored: string[], crossChecks: CrossCheck[]}}
 */
export function parseExport(file, layout) {
  const rows = readRows(Buffer.isBuffer(file) ? file : readFileSync(file), layout);
  const byLabel = new Map(rows.filter(r => r.value !== '').map(r => [r.label, r.value]));
  const dateRaw = byLabel.get(layout.identity.post_date);
  const identity = { post_url: byLabel.get(layout.identity.post_url) ?? null, post_date: dateRaw === undefined ? null : isoDate(dateRaw) };
  /** @type {Record<string, number|string|null>} */ const counts = {};
  for (const [label, name] of Object.entries(layout.counts)) counts[name] = byLabel.has(label) ? toCount(/** @type {string} */ (byLabel.get(label))) : null;
  const known = new Set([...Object.keys(layout.counts), ...Object.values(layout.identity), ...Object.keys(layout.crossCheck || {})]);
  const ignored = rows.filter(r => r.value !== '' && !known.has(r.label)).map(r => r.label);
  /** @type {CrossCheck[]} */ const crossChecks = [];
  for (const [label, names] of Object.entries(layout.crossCheck || {})) {
    const raw = byLabel.get(label);
    if (raw === undefined) { crossChecks.push({ label, export: null, sum: null, status: 'absent' }); continue; }
    const exp = toCount(raw), parts = names.map(n => counts[n]);
    if (typeof exp !== 'number' || parts.some(v => typeof v !== 'number')) { crossChecks.push({ label, export: typeof exp === 'number' ? exp : null, sum: null, status: 'invalid' }); continue; }
    const sum = /** @type {number[]} */ (parts).reduce((t, v) => t + v, 0);
    crossChecks.push({ label, export: exp, sum, status: sum === exp ? 'pass' : 'mismatch' });
  }
  return { identity, counts, ignored, crossChecks };
}

/** A post URL without query, fragment or trailing slash. @param {string} url */
export function normalizeUrl(url) {
  return url.trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
}

/**
 * @param {{post_url: string|null}} identity @param {{slug: string, post_url?: string}[]} posts
 * @returns {{post: {slug: string, published_at?: string}} | {unsettled: 'no_match'|'ambiguous', url: string}}
 */
export function matchPost(identity, posts) {
  const url = normalizeUrl(identity.post_url || '');
  const hits = url ? posts.filter(p => typeof p.post_url === 'string' && normalizeUrl(p.post_url) === url) : [];
  if (hits.length === 1) return { post: hits[0] };
  return { unsettled: hits.length ? 'ambiguous' : 'no_match', url };
}

// ---- summary ------------------------------------------------------------------------------------------------------

/** @param {Record<string, string|number>[]} rows */
function summaryMarkdown(rows) {
  const lines = ['No comparison until 8 posts are out (card 2)', ''];
  if (rows.length) {
    const cols = Object.keys(rows[0]);
    lines.push(`| ${cols.join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`);
    for (const r of rows) lines.push(`| ${cols.map(c => String(r[c]).replace(/\|/g, '\\|')).join(' | ')} |`);
  }
  return `${lines.join('\n')}\n`;
}

// ---- CLI ----------------------------------------------------------------------------------------------------------

/** @param {string[]} argv */
function main(argv) {
  const args = { file: '', layout: 'linkedin-single-post', write: false, root: REPO_ROOT };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--write') args.write = true;
    else if (argv[i] === '--layout') args.layout = argv[++i];
    else if (argv[i] === '--root') args.root = resolve(argv[++i]);
    else if (!args.file) args.file = argv[i];
    else return fail(1, `unexpected argument ${argv[i]}`);
  }
  if (!args.file) return fail(1, 'usage: node tools/metrics/import-analytics.mjs <export.xlsx> [--layout linkedin-single-post] [--write]');
  const root = args.root;
  try {
    const layouts = JSON.parse(readFileSync(join(root, 'config/analytics-exports.json'), 'utf8')).layouts || {};
    const layout = layouts[args.layout];
    if (!layout) return fail(1, `no layout "${args.layout}" in config/analytics-exports.json`);
    const defs = loadMetricDefs(root);
    const problems = validateMetricDefs(defs);
    const unknown = Object.values(layout.counts).filter(c => !defs.counts.includes(/** @type {string} */ (c)));
    if (problems.length || unknown.length) return fail(1, [...problems, ...unknown.map(c => `layout "${args.layout}" maps to "${c}", which config/metrics.json does not declare`)].join('\n'));

    const bytes = readFileSync(args.file);
    const parsed = parseExport(bytes, layout);
    const match = matchPost(parsed.identity, loadPosts(root));
    if ('unsettled' in match) { process.stdout.write(`${JSON.stringify({ unsettled: match.unsettled, url: match.url }, null, 2)}\n`); return 2; }

    const slug = match.post.slug;
    const metricsDir = resolve(root, 'private/metrics');
    const out = resolve(metricsDir, `${slug}.json`);
    const summaryFile = resolve(metricsDir, 'summary.md');
    if (dirname(out) !== metricsDir) return fail(1, `refusing to write outside private/metrics/: ${out}`);

    const source = { file: basename(args.file), sha256: createHash('sha256').update(bytes).digest('hex'), range: parsed.identity.post_date ?? '' };
    const today = new Date().toISOString().slice(0, 10);
    const record = { ...metricsRecord({ slug, counts: /** @type {any} */ (parsed.counts), source, measuredOn: today }, defs), cross_checks: parsed.crossChecks };
    const notes = [];
    if (parsed.identity.post_date !== (match.post.published_at ?? null)) notes.push(`post date ${parsed.identity.post_date} differs from the post record's published_at ${match.post.published_at ?? '(none)'}; reported, not changed`);
    for (const c of parsed.crossChecks) if (c.status !== 'pass') notes.push(`cross-check "${c.label}": ${c.status} (export ${c.export}, sum ${c.sum})`);
    const report = { record, ignored_labels: parsed.ignored, notes, written: /** @type {string[]} */ ([]) };

    if (args.write) {
      mkdirSync(metricsDir, { recursive: true });
      writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`);
      const records = readdirSync(metricsDir).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(readFileSync(join(metricsDir, f), 'utf8')));
      const posts = loadPosts(root);
      const order = (/** @type {{slug: string}} */ r) => `${posts.find(p => p.slug === r.slug)?.published_at ?? ''} ${r.slug}`;
      records.sort((a, b) => order(a).localeCompare(order(b)));
      const vocab = existsSync(join(root, 'config/formats')) ? loadVocabulary(root) : undefined;
      writeFileSync(summaryFile, summaryMarkdown(summaryRows(records, posts, defs, vocab)));
      report.written.push(out, summaryFile);
    }
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return 0;
  } catch (e) {
    return fail(1, /** @type {Error} */ (e).message);
  }
}

/** @param {number} code @param {string} msg */
function fail(code, msg) { process.stderr.write(`import-analytics: ${msg}\n`); return code; }

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
