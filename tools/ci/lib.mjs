// @ts-check
// Purpose: shared helpers for the series CI: load config, rules and posts; find each post's artifacts; parse prose.
// Usage: imported by tools/ci/run.mjs, the checks in tools/ci/checks/ and the record tools.
// Output: none (library).
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import YAML from 'yaml';

/** @typedef {'HIGH'|'MED'|'LOW'} Level */
/** @typedef {{level?: Level, file?: string, line?: number, msg: string}} Finding */
/** @typedef {{id: string, theme: string, tier: 'auto'|'listed'|'ask', type: 'script'|'render'|'judged'|'card',
 *   level: Level, applies_to: string[], check?: string, rubric?: string, card_template?: string,
 *   params?: Record<string, any>, formats?: string[], sources: string[], condition: string, action: string,
 *   owner: string, review_by: string, version: number, fixtures?: {pass: string, fail: string}}} Rule */
/** @typedef {{slug: string, title: string, status: string, dir: string, format?: string, animation?: string, evidence?: string[],
 *   post_type?: string, link_placement?: string, opener?: string | null, published_at?: string, post_url?: string,
 *   opening?: {title?: string, problem?: string, promise?: string},
 *   closing?: {recap?: string}}} Post */

export const LEVELS = /** @type {Level[]} */ (['HIGH', 'MED', 'LOW']);
export const TIERS = ['auto', 'listed', 'ask'];
export const TYPES = ['script', 'render', 'judged', 'card'];
/** Rule types that must carry fixtures (tools/ci/build-fixtures.mjs builds them). config/rule.schema.json allOf says the same. */
export const FIXTURE_TYPES = ['script', 'render'];
export const SCHEMA_VERSION = 2;
/** Fields every rule has had since schema 1, and the ones schema 2 added. config/rule.schema.json `required` = both. */
export const BASE_RULE_FIELDS = ['id', 'theme', 'tier', 'type', 'level', 'applies_to', 'sources'];
export const NEW_RULE_FIELDS = ['condition', 'action', 'owner', 'review_by', 'version'];
export const REQUIRED_RULE_FIELDS = [...BASE_RULE_FIELDS, ...NEW_RULE_FIELDS];

/**
 * @typedef {{in: string, files?: string[], dirWith?: string, file?: string, appliesWhen?: string}} Locator
 * @typedef {{format: string, description?: string, default?: boolean, requiredWhenEnforced: string[], file: string}} FormatSpec
 * @typedef {{kinds: Record<string, Locator>, formats: Record<string, FormatSpec>, defaultFormat: string, loadProblems: string[]}} Vocabulary
 */

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LOCATOR_SITES = ['post', 'animation'];

/**
 * The series vocabulary, read from config/artifact-kinds.json (artifact kinds and where each is found) and
 * config/formats/*.json (one spec per post format). Unreadable files become `loadProblems`; validateVocabulary reports them.
 * @param {string} root @returns {Vocabulary}
 */
export function loadVocabulary(root) {
  /** @type {string[]} */
  const loadProblems = [];
  const readJson = (/** @type {string} */ file) => {
    try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) {
      loadProblems.push(`${relative(root, file)}: ${/** @type {Error} */ (e).message}`);
      return null;
    }
  };
  const kindsDoc = readJson(join(root, 'config/artifact-kinds.json'));
  const kinds = kindsDoc && kindsDoc.kinds && typeof kindsDoc.kinds === 'object' ? kindsDoc.kinds : {};
  /** @type {Record<string, FormatSpec>} */
  const formats = {};
  const dir = join(root, 'config/formats');
  const files = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.json')).sort() : [];
  if (!files.length) loadProblems.push('config/formats: no format specs');
  for (const f of files) {
    const doc = readJson(join(dir, f));
    if (doc && typeof doc === 'object') formats[f.slice(0, -'.json'.length)] = { ...doc, file: f };
  }
  const defaults = Object.keys(formats).filter(n => formats[n].default === true);
  return { kinds, formats, defaultFormat: defaults[0] || '', loadProblems };
}

/** @type {Vocabulary | undefined} */
let cachedVocabulary;
/** The vocabulary of this repo, for callers that pass none. @returns {Vocabulary} */
export const defaultVocabulary = () => (cachedVocabulary ??= loadVocabulary(REPO_ROOT));

/**
 * Consistency of the vocabulary files. @param {Vocabulary} vocab @returns {string[]} problems, empty when consistent
 */
export function validateVocabulary(vocab) {
  const problems = [...vocab.loadProblems];
  const known = new Set(Object.keys(vocab.kinds));
  for (const [name, loc] of Object.entries(vocab.kinds)) {
    const tag = `config/artifact-kinds.json kind "${name}"`;
    if (!loc || !LOCATOR_SITES.includes(loc.in)) { problems.push(`${tag}: "in" must be one of ${LOCATOR_SITES.join(', ')}`); continue; }
    if (loc.in === 'post' && !(Array.isArray(loc.files) && loc.files.length && loc.files.every(f => typeof f === 'string' && f))) problems.push(`${tag}: a post kind needs "files", a list of file names`);
    if (loc.in === 'animation' && !(typeof loc.dirWith === 'string' && loc.dirWith) && !(typeof loc.file === 'string' && loc.file)) problems.push(`${tag}: an animation kind needs "dirWith" or "file"`);
    if (loc.appliesWhen !== undefined && !known.has(loc.appliesWhen)) problems.push(`${tag}: appliesWhen names unknown kind "${loc.appliesWhen}"`);
  }
  const names = Object.keys(vocab.formats);
  const defaults = names.filter(n => vocab.formats[n].default === true);
  if (names.length && defaults.length !== 1) problems.push(`config/formats: exactly one format must have "default": true (found ${defaults.length})`);
  for (const n of names) {
    const spec = vocab.formats[n];
    const tag = `config/formats/${spec.file}`;
    if (spec.format !== n) problems.push(`${tag}: "format" must be "${n}" (the file name)`);
    if (!Array.isArray(spec.requiredWhenEnforced)) problems.push(`${tag}: requiredWhenEnforced must be a list of artifact kinds`);
    else for (const k of spec.requiredWhenEnforced) if (!known.has(k)) problems.push(`${tag}: requiredWhenEnforced names unknown kind "${k}"`);
  }
  return problems;
}

/** A post's format; posts without one get the default format. @param {Post} post @param {Vocabulary} [vocab] */
export const formatOf = (post, vocab = defaultVocabulary()) => post.format || vocab.defaultFormat;

/** @param {string} root */
export function loadSeries(root) {
  return JSON.parse(readFileSync(join(root, 'config/series.json'), 'utf8'));
}

/**
 * The ids in config/catalogues/openers.yaml, the only values a post's `opener` may take (null is also allowed).
 * A missing or unreadable file is an error that names the file, never an empty list that would pass everything.
 * @param {string} root @returns {string[]}
 */
export function loadOpeners(root) {
  const rel = 'config/catalogues/openers.yaml';
  const file = join(root, rel);
  if (!existsSync(file)) throw new Error(`${rel} not found: posts name their opener from this catalogue`);
  const doc = YAML.parse(readFileSync(file, 'utf8'));
  const list = doc && Array.isArray(doc.openers) ? doc.openers : null;
  if (!list || list.length === 0 || list.some((/** @type {any} */ o) => !o || typeof o.id !== 'string' || !o.id.trim())) {
    throw new Error(`${rel} must hold an "openers" list in which every entry has an id`);
  }
  return list.map((/** @type {{id: string}} */ o) => o.id);
}

/**
 * Posts from config/posts.json (public: published posts) plus private/posts.json when present (drafts in progress).
 * A slug in both comes from the public file.
 * @param {string} root @returns {Post[]}
 */
export function loadPosts(root) {
  const pub = JSON.parse(readFileSync(join(root, 'config/posts.json'), 'utf8')).posts;
  const privFile = join(root, 'private/posts.json');
  const priv = existsSync(privFile) ? JSON.parse(readFileSync(privFile, 'utf8')).posts : [];
  const bySlug = new Map();
  for (const p of [...priv, ...pub]) bySlug.set(p.slug, p);
  return [...bySlug.values()];
}

/**
 * The redaction list never lives in the public repo. It comes from env REDACTION_PATTERNS_JSON (CI secret) or
 * private/redaction.json (local). Returns null when neither is there.
 * @param {string} root @returns {{label: string, regex: string, flags: string}[] | null}
 */
export function loadRedactionPatterns(root) {
  const fromEnv = process.env.REDACTION_PATTERNS_JSON;
  const file = join(root, 'private/redaction.json');
  const raw = fromEnv && fromEnv.trim() ? fromEnv : existsSync(file) ? readFileSync(file, 'utf8') : null;
  if (!raw) return null;
  const doc = JSON.parse(raw);
  const patterns = Array.isArray(doc) ? doc : doc.patterns;
  if (!Array.isArray(patterns) || patterns.length === 0) return null;
  return patterns;
}

/** @param {string} root @returns {Rule[]} */
export function loadRules(root) {
  const doc = YAML.parse(readFileSync(join(root, 'rules.yaml'), 'utf8'));
  if (!doc || !Array.isArray(doc.rules)) throw new Error('rules.yaml: no `rules:` list');
  if (doc.schema_version !== SCHEMA_VERSION) throw new Error(`rules.yaml: schema_version must be ${SCHEMA_VERSION}`);
  return doc.rules;
}

/**
 * Meta-check: every rule is well formed and has a working home.
 * @param {Rule[]} rules @param {string} root @param {string} checksDir
 * @returns {string[]} problems, empty when every rule is enforceable
 */
export function validateRules(rules, root, checksDir, vocab = defaultVocabulary()) {
  const problems = [];
  const formatNames = Object.keys(vocab.formats);
  const seen = new Set();
  for (const r of rules) {
    const tag = r.id || '(no id)';
    if (!/^R\d{2,}$/.test(r.id || '')) problems.push(`${tag}: id must look like R01`);
    if (seen.has(r.id)) problems.push(`${tag}: duplicate id`);
    seen.add(r.id);
    if (!r.theme) problems.push(`${tag}: no theme`);
    if (!TIERS.includes(r.tier)) problems.push(`${tag}: tier must be one of ${TIERS.join(', ')}`);
    if (!TYPES.includes(r.type)) problems.push(`${tag}: type must be one of ${TYPES.join(', ')}`);
    if (!LEVELS.includes(r.level)) problems.push(`${tag}: level must be one of ${LEVELS.join(', ')}`);
    if (!Array.isArray(r.sources) || r.sources.length === 0) problems.push(`${tag}: no sources (where the rule came from)`);
    if (r.formats !== undefined && (!Array.isArray(r.formats) || r.formats.some(f => !formatNames.includes(f)))) {
      problems.push(`${tag}: formats must be a list of ${formatNames.join(', ')}`);
    }
    if (!Array.isArray(r.applies_to)) problems.push(`${tag}: applies_to must be a list`);
    else for (const k of r.applies_to) if (!Object.hasOwn(vocab.kinds, k)) problems.push(`${tag}: unknown artifact kind "${k}"`);
    if (r.type === 'script' || r.type === 'render') {
      if (!r.check) problems.push(`${tag}: ${r.type} rule has no check`);
      else if (!existsSync(join(checksDir, `${r.check}.mjs`))) problems.push(`${tag}: check "${r.check}" not found in tools/ci/checks/`);
    }
    if (r.type === 'judged') {
      if (!r.rubric) problems.push(`${tag}: judged rule has no rubric`);
      else if (!existsSync(join(root, r.rubric))) problems.push(`${tag}: rubric ${r.rubric} not found`);
    }
    if (r.type === 'card') {
      if (r.tier !== 'ask') problems.push(`${tag}: a card rule must be tier ask`);
      if (!r.card_template) problems.push(`${tag}: card rule has no card_template`);
      else if (!existsSync(join(root, r.card_template))) problems.push(`${tag}: card template ${r.card_template} not found`);
    }
    if (r.tier === 'ask' && r.type !== 'card') problems.push(`${tag}: tier ask must be a card rule`);
    for (const f of ['condition', 'action', 'owner']) {
      if (typeof r[f] !== 'string' || !r[f].trim()) problems.push(`${tag}: no ${f}`);
    }
    if (typeof r.review_by !== 'string' || !isRealDate(r.review_by)) problems.push(`${tag}: review_by must be a date like 2027-03-10`);
    if (!Number.isInteger(r.version) || r.version < 1) problems.push(`${tag}: version must be an integer of 1 or more`);
    if (r.fixtures === undefined && FIXTURE_TYPES.includes(r.type)) {
      problems.push(`${tag}: ${r.type} rule has no fixtures (tools/ci/fixtures/${tag}/pass and fail; see tools/ci/build-fixtures.mjs)`);
    }
    if (r.fixtures !== undefined) {
      const fx = r.fixtures;
      const ok = fx && typeof fx === 'object' && !Array.isArray(fx) && Object.keys(fx).sort().join() === 'fail,pass'
        && typeof fx.pass === 'string' && fx.pass && typeof fx.fail === 'string' && fx.fail;
      if (!ok) problems.push(`${tag}: fixtures must be {pass: <path>, fail: <path>}`);
    }
  }
  return problems;
}

/** @param {string} s true for a real calendar date written YYYY-MM-DD */
function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** @typedef {{slug: string, reason: string, review_by: string}} Waiver */

/** Waivers from config/waivers.json (none when the file is absent). @param {string} root @returns {Waiver[]} */
export function loadWaivers(root) {
  const file = join(root, 'config/waivers.json');
  if (!existsSync(file)) return [];
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  return Array.isArray(doc.waivers) ? doc.waivers : [];
}

/** @param {Waiver[]} waivers @param {Post[]} posts @returns {string[]} problems */
export function validateWaivers(waivers, posts) {
  const problems = [];
  const slugs = new Set(posts.map(p => p.slug));
  const seen = new Set();
  for (const [i, w] of waivers.entries()) {
    const tag = `config/waivers.json #${i + 1} (${w && w.slug})`;
    if (!w || !slugs.has(w.slug)) problems.push(`${tag}: no post with that slug`);
    if (w && seen.has(w.slug)) problems.push(`${tag}: duplicate waiver`);
    if (w) seen.add(w.slug);
    if (!w || typeof w.reason !== 'string' || !w.reason.trim()) problems.push(`${tag}: no reason`);
    if (!w || typeof w.review_by !== 'string' || !isRealDate(w.review_by)) problems.push(`${tag}: review_by must be a date like 2027-03-31`);
  }
  return problems;
}

/** Most words in an opening promise: one line that can be spoken in the first seconds. */
export const MAX_PROMISE_WORDS = 20;
/** Most words in the opening problem, and in the closing recap (the problem and the solution restated). */
export const MAX_PROBLEM_WORDS = 12;
export const MAX_RECAP_WORDS = 30;

/**
 * Shape of a post's `opening` {title?, problem, promise}: each field present is a non-empty string, the problem at most
 * MAX_PROBLEM_WORDS words and the promise at most MAX_PROMISE_WORDS. Whether a video post has them is rule R34's call
 * (waivable for published posts), not a validation failure.
 * @param {string} tag @param {any} o @returns {string[]}
 */
export function openingShapeProblems(tag, o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return [`${tag}: opening must be an object {problem, promise}`];
  const out = [];
  for (const k of ['title', 'problem', 'promise']) if (o[k] !== undefined && (typeof o[k] !== 'string' || !o[k].trim())) out.push(`${tag}: opening.${k} must be a non-empty string`);
  if (typeof o.problem === 'string' && o.problem.trim() && wordCount(o.problem) > MAX_PROBLEM_WORDS) out.push(`${tag}: opening.problem is over ${MAX_PROBLEM_WORDS} words`);
  if (typeof o.promise === 'string' && o.promise.trim() && wordCount(o.promise) > MAX_PROMISE_WORDS) out.push(`${tag}: opening.promise is over ${MAX_PROMISE_WORDS} words`);
  return out;
}

/**
 * Shape of a post's `closing` {recap}: the recap, when present, is a non-empty string of at most MAX_RECAP_WORDS words.
 * @param {string} tag @param {any} c @returns {string[]}
 */
export function closingShapeProblems(tag, c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return [`${tag}: closing must be an object {recap}`];
  const out = [];
  if (c.recap !== undefined && (typeof c.recap !== 'string' || !c.recap.trim())) out.push(`${tag}: closing.recap must be a non-empty string`);
  if (typeof c.recap === 'string' && c.recap.trim() && wordCount(c.recap) > MAX_RECAP_WORDS) out.push(`${tag}: closing.recap is over ${MAX_RECAP_WORDS} words`);
  return out;
}

/** Longest video a post may allow itself with `video_max_sec`. */
export const VIDEO_MAX_SEC_CEILING = 150;

/**
 * Results-tracking fields of each post record. Allowed values come from config/series.json (postTypes, linkPlacements).
 * A published post needs published_at, post_url and link_placement; post_type is a label and stays optional.
 * loadPosts does not keep which file a slug came from, so problems are tagged by slug only.
 * An `opener` must be null or an id in config/catalogues/openers.yaml (`openers`; read from the repo when not given).
 * @param {Post[]} posts @param {{postTypes?: string[], linkPlacements?: string[]}} series @param {string[]} [openers] @returns {string[]} problems
 */
export function validatePosts(posts, series, openers = loadOpeners(REPO_ROOT)) {
  const problems = [];
  for (const p of posts) {
    const tag = `posts (${p.slug})`;
    if (p.post_type !== undefined && !(series.postTypes || []).includes(p.post_type)) problems.push(`${tag}: post_type "${p.post_type}" is not in config/series.json postTypes`);
    if (p.link_placement !== undefined && !(series.linkPlacements || []).includes(p.link_placement)) problems.push(`${tag}: link_placement "${p.link_placement}" is not in config/series.json linkPlacements`);
    if (p.opener !== undefined && p.opener !== null && (typeof p.opener !== 'string' || !p.opener.trim())) problems.push(`${tag}: opener must be a non-empty string or null`);
    else if (typeof p.opener === 'string' && !openers.includes(p.opener)) problems.push(`${tag}: opener "${p.opener}" is not in config/catalogues/openers.yaml`);
    if (p.opening !== undefined) problems.push(...openingShapeProblems(tag, p.opening));
    if (p.closing !== undefined) problems.push(...closingShapeProblems(tag, p.closing));
    if (p.video_max_sec !== undefined) {
      const ceiling = VIDEO_MAX_SEC_CEILING;
      if (typeof p.video_max_sec !== 'number' || !Number.isFinite(p.video_max_sec) || p.video_max_sec <= 0) problems.push(`${tag}: video_max_sec must be a positive number of seconds`);
      else if (p.video_max_sec > ceiling) problems.push(`${tag}: video_max_sec ${p.video_max_sec} is over the ${ceiling} s ceiling`);
    }
    if (p.status !== 'published') continue;
    if (typeof p.published_at !== 'string' || !isRealDate(p.published_at)) problems.push(`${tag}: a published post needs published_at as a real date like 2026-08-29`);
    if (typeof p.post_url !== 'string' || !p.post_url.startsWith('https://www.linkedin.com/')) problems.push(`${tag}: a published post needs post_url starting with https://www.linkedin.com/`);
    if (p.link_placement === undefined) problems.push(`${tag}: a published post needs link_placement`);
  }
  return problems;
}

/**
 * The gate for a post: enforced when its status is in series.enforcedStatuses; waived when it is enforced and a waiver
 * names it with a review_by on or after `today` (an expired waiver no longer waives).
 * @param {Post} post @param {{enforcedStatuses: string[]}} series @param {Waiver[]} waivers @param {string} today YYYY-MM-DD
 * @returns {{enforced: boolean, waived: boolean, waiver: Waiver | null}}
 */
export function gateFor(post, series, waivers, today) {
  const enforced = series.enforcedStatuses.includes(post.status);
  const waiver = waivers.find(w => w.slug === post.slug) || null;
  return { enforced, waived: enforced && waiver !== null && isRealDate(waiver.review_by) && waiver.review_by >= today, waiver };
}

/**
 * Rules whose review_by is before `today`. Not a validation problem: run.mjs lists them as MED lines.
 * @param {Rule[]} rules @param {string} today YYYY-MM-DD @returns {Rule[]}
 */
export function pastReview(rules, today) {
  return rules.filter(r => typeof r.review_by === 'string' && isRealDate(r.review_by) && r.review_by < today);
}

/** @param {string} dir @param {string[]} names */
function firstExisting(dir, names) {
  for (const n of names) if (existsSync(join(dir, n))) return join(dir, n);
  return null;
}

/**
 * The files that make up a post, by artifact kind (config/artifact-kinds.json). Missing kinds are null.
 * @param {string} root @param {Post} post @param {Vocabulary} [vocab]
 */
export function artifactsFor(root, post, vocab = defaultVocabulary()) {
  const dir = join(root, post.dir);
  const anim = post.animation ? join(root, post.animation) : null;
  /** @type {Record<string, any>} */
  const art = {};
  for (const [name, loc] of Object.entries(vocab.kinds)) {
    if (loc.in === 'post') art[name] = firstExisting(dir, loc.files || []);
    else if (loc.dirWith) art[name] = anim && existsSync(join(anim, loc.dirWith)) ? anim : null;
    else art[name] = anim && existsSync(anim) && loc.file ? join(anim, loc.file) : null;
  }
  art.judgeRecord = join(dir, 'judge-record.json');
  art.evidence = (post.evidence || []).map(e => join(root, e));
  return art;
}

/**
 * The kinds a rule can look at for this post: a kind counts when its file is found, or, for a kind with `appliesWhen`,
 * when the kind it names is found (a render rule runs on any composition, with or without a render record).
 * @param {any} art @param {string[]} kinds @param {Vocabulary} [vocab] @returns {string[]}
 */
export function presentKinds(art, kinds, vocab = defaultVocabulary()) {
  return kinds.filter(k => Boolean(art[vocab.kinds[k] && vocab.kinds[k].appliesWhen ? vocab.kinds[k].appliesWhen : k]));
}

/**
 * The kinds a format requires that the post does not have: the file must exist (a render record has to be there, not just expected).
 * @param {any} art @param {string} format @param {Vocabulary} [vocab] @returns {string[]}
 */
export function missingRequired(art, format, vocab = defaultVocabulary()) {
  const spec = vocab.formats[format];
  if (!spec) return [];
  return spec.requiredWhenEnforced.filter(k => !(art[k] && (!vocab.kinds[k].file || existsSync(art[k]))));
}

const SKIP_DIRS = new Set(['vendor', 'renders', 'node_modules', 'narration', 'frames', 'audio', '.thumbnails', '.hyperframes', 'fonts', 'source']);
const SOURCE_EXT = /\.(html|js|mjs|css|json)$/;

/**
 * Text source files of a composition (no vendored libraries, renders, audio, the files animation kinds name, e.g. the render record, or the video runner's own outputs).
 * @param {string} dir @param {Vocabulary} [vocab] @returns {string[]}
 */
export function compositionFiles(dir, vocab = defaultVocabulary()) {
  const skipNames = new Set(['package-lock.json', 'video-run.json', 'hyperframes-check.json', ...Object.values(vocab.kinds).filter(l => l.in === 'animation' && l.file).map(l => /** @type {string} */ (l.file))]);
  /** @type {string[]} */
  const out = [];
  const walk = (/** @type {string} */ d) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { if (!SKIP_DIRS.has(name)) walk(p); continue; }
      if (!SOURCE_EXT.test(name)) continue;
      if (skipNames.has(name)) continue;
      out.push(p);
    }
  };
  walk(dir);
  return out;
}

/** sha256 over a composition's source files (paths and contents), so a record goes stale when any scene changes.
 * @param {string} dir */
export function compositionHash(dir) {
  const h = createHash('sha256');
  for (const f of compositionFiles(dir)) {
    h.update(relative(dir, f));
    h.update('\0');
    h.update(readFileSync(f));
    h.update('\0');
  }
  return h.digest('hex');
}

/** @param {string} path */
export function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/**
 * The post copy of a LinkedIn file: the lines after "**Post copy" up to the first `---`.
 * Without that marker: everything after the first heading up to the first `---`.
 * @param {string} md
 */
export function extractTeaserCopy(md) {
  const lines = md.split('\n');
  let start = lines.findIndex(l => /^\*\*Post copy/i.test(l.trim()));
  if (start === -1) start = lines.findIndex(l => l.startsWith('# '));
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(l => /^---\s*$/.test(l));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n').trim();
}

/** Article prose without headings. @param {string} md */
export function articleBody(md) {
  return md.split('\n').filter(l => !/^#{1,6}\s/.test(l)).join('\n').trim();
}

/** @param {string} text */
export function wordCount(text) {
  return text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Remove what is not prose claims: code spans, URLs, markdown link targets, file names. @param {string} text */
export function stripNonClaims(text) {
  return text
    .replace(/\b(topic|module|week|scene|step|section|level|layer|part|chapter|stop|lesson|rule)\s+\d+(?:\.\d+)*/gi, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/\]\([^)]*\)/g, ']')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\b[\w-]+\.(mp4|md|png|pdf|mjs|js|json|wav|css|html)\b/g, ' ');
}

/**
 * Numbers a reader would take as facts. Integers under 10 without a unit are skipped (the voice writes small counts
 * as words, and step labels like "Week 5" are not claims).
 * @param {string} text @returns {{raw: string, value: string}[]}
 */
export function extractNumbers(text) {
  const clean = stripNonClaims(text);
  const re = /(?<![\w.,])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s?(x|×|%|k|K|m|M)?(?![\w])/g;
  /** @type {{raw: string, value: string}[]} */
  const out = [];
  for (const m of clean.matchAll(re)) {
    const whole = m[1].replace(/,/g, '');
    const value = m[2] ? `${whole}.${m[2]}` : whole;
    if (!m[2] && !m[3] && Number(whole) < 10) continue;
    out.push({ raw: m[0].trim(), value });
  }
  return out;
}

/** True when the number appears in the evidence text as a whole number token. @param {string} value @param {string} evidence */
export function numberInEvidence(value, evidence) {
  const norm = evidence.replace(/(\d),(?=\d{3}\b)/g, '$1');
  const esc = value.replace('.', '\\.');
  return new RegExp(`(?<![\\d.])${esc}(?![\\d])`).test(norm);
}

/** 1-based line number of a character offset. @param {string} text @param {number} index */
export function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}
