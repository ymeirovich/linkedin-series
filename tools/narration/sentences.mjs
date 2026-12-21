// @ts-check
// Purpose: build a post's narration/sentences.json from its narration script (markdown), with no model session.
//          Scenes are blocks (`**Scene N**` headings or blank-line paragraphs), one sentence per entry, stable ids.
//          The first sentences are opening.problem then opening.promise (scene `opening`), the last is closing.recap
//          (scene `closing`), when the post entry has those fields. A sentence whose text is unchanged keeps its id,
//          `say`, `beats` and `stress`; every other top-level key of an existing sentences.json is kept.
// Usage:   node tools/narration/sentences.mjs --post <slug> [--check]      (npm run sentences -- --post <slug> [--check])
//          --check reports drift between the script and sentences.json without writing.
// Output:  <post.animation>/narration/sentences.json; a summary on stdout. Exit 0 written or no drift, 1 drift under --check, 2 error.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadPosts } from '../ci/lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** @typedef {{id: string, scene: string, text: string, say?: string, beats?: string[], stress?: string[]}} Sentence */

/** An input problem the caller can fix; the shell turns it into exit 2. */
export class SentencesError extends Error {}

const ABBREVIATIONS = /\b(?:e\.g|i\.e|vs|etc|Mr|Mrs|Ms|Dr|St|No)\.$/;

/** Markdown to plain spoken text: links keep their label, emphasis and code marks go, spaces collapse. @param {string} md @returns {string} */
export function plainText(md) {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]+/g, '')
    .replace(/^\s*(?:>|[-+]\s|\d+[.)]\s)\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Splits one paragraph into sentences at . ! ? followed by a space and a capital, digit or quote. @param {string} text @returns {string[]} */
export function splitSentences(text) {
  const out = []; let cur = '';
  for (const piece of text.split(/(?<=[.!?]["”')\]]?)\s+(?=["“'(A-Z0-9])/)) {
    cur = cur ? `${cur} ${piece}` : piece;
    if (ABBREVIATIONS.test(cur)) continue;
    out.push(cur); cur = '';
  }
  if (cur) out.push(cur);
  return out.map(s => s.trim()).filter(Boolean);
}

/**
 * The scenes of a narration script. A line `**Scene N**` (or `**Scene N: name**`, `## Scene N`) starts a scene; without such
 * headings every blank-line paragraph is one scene. Other headings (# …) are titles and are not narrated.
 * @param {string} md @returns {{scene: string, sentences: string[]}[]}
 */
export function parseScript(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const heading = /^\s*(?:#{1,6}\s*)?\*{0,2}Scene\s+\d+\b[^\n]*$/i;
  const hasHeadings = lines.some(l => heading.test(l));
  /** @type {string[]} */ const blocks = [];
  if (hasHeadings) {
    /** @type {string[] | null} */ let cur = null;
    for (const l of lines) {
      if (heading.test(l)) { if (cur) blocks.push(cur.join(' ')); cur = []; }
      else if (cur && !/^\s*#{1,6}\s/.test(l)) cur.push(l);
    }
    if (cur) blocks.push(cur.join(' '));
  } else {
    let cur = [];
    for (const l of lines) {
      if (/^\s*#{1,6}\s/.test(l)) continue;
      if (l.trim() === '') { if (cur.length) blocks.push(cur.join(' ')); cur = []; } else cur.push(l);
    }
    if (cur.length) blocks.push(cur.join(' '));
  }
  return blocks.map(b => plainText(b)).filter(Boolean).map((b, i) => ({ scene: `scene${i + 1}`, sentences: splitSentences(b) }));
}

/** @param {string} id @returns {number} the number in an id like s07, else -1 */
const idNumber = id => { const m = /^s(\d+)$/.exec(id); return m ? Number(m[1]) : -1; };

/**
 * Sentences for a post: opening, the script's scenes, closing; ids and fields kept from `existing` when the text is the same.
 * @param {{script: string, opening?: {problem?: string, promise?: string}, closing?: {recap?: string}, existing?: Sentence[]}} f
 * @returns {Sentence[]}
 */
export function buildSentences(f) {
  /** @type {{scene: string, text: string}[]} */ const fresh = [];
  const o = f.opening || {};
  if (o.problem) fresh.push({ scene: 'opening', text: plainText(o.problem) });
  if (o.promise) fresh.push({ scene: 'opening', text: plainText(o.promise) });
  // a script that already starts with the opening's promise (budgets does) must not say it twice
  const lead = new Set(fresh.map(x => x.text));
  let scenes = parseScript(f.script);
  while (scenes.length && scenes[0].sentences.length && lead.has(scenes[0].sentences[0])) {
    scenes[0].sentences.shift();
    if (!scenes[0].sentences.length) scenes = scenes.slice(1);
  }
  for (const sc of scenes) for (const t of sc.sentences) fresh.push({ scene: sc.scene, text: t });
  if (f.closing && f.closing.recap) fresh.push({ scene: 'closing', text: plainText(f.closing.recap) });

  const existing = f.existing || [];
  /** @type {Map<string, Sentence[]>} */ const byText = new Map();
  for (const s of existing) byText.set(s.text, [...(byText.get(s.text) || []), s]);
  const taken = new Set();
  let next = Math.max(-1, ...existing.map(s => idNumber(s.id))) + 1;
  const sequential = !existing.length;
  return fresh.map((s, i) => {
    const kept = (byText.get(s.text) || []).find(e => !taken.has(e.id));
    if (kept) { taken.add(kept.id); return { ...kept, scene: s.scene }; }
    const id = `s${String(sequential ? i : next++).padStart(2, '0')}`;
    return { id, scene: s.scene, text: s.text };
  });
}

/**
 * Drift between the sentences a script produces and the ones on disk.
 * @param {Sentence[]} built @param {Sentence[]} onDisk
 * @returns {{added: Sentence[], removed: Sentence[], moved: string[], same: number, drift: boolean}}
 */
export function drift(built, onDisk) {
  const diskText = new Set(onDisk.map(s => s.text));
  const builtText = new Set(built.map(s => s.text));
  const added = built.filter(s => !diskText.has(s.text));
  const removed = onDisk.filter(s => !builtText.has(s.text));
  const common = built.filter(s => diskText.has(s.text));
  const diskOrder = onDisk.filter(s => builtText.has(s.text)).map(s => s.text);
  const moved = common.filter((s, i) => s.text !== diskOrder[i]).map(s => s.id);
  return { added, removed, moved, same: common.length - moved.length, drift: added.length + removed.length + moved.length > 0 };
}

/** The narration script file of a post folder: narration-script.md, else the single *narration*.md. @param {string} dir @returns {string | null} */
export function findScript(dir) {
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir);
  const exact = files.find(f => f === 'narration-script.md');
  const any = files.filter(f => /narration.*\.md$/.test(f) && !/review/.test(f));
  const pick = exact || (any.length === 1 ? any[0] : null);
  return pick ? join(dir, pick) : null;
}

/**
 * @param {string} root @param {string} slug @param {{check?: boolean}} [opts]
 * @returns {{lines: string[], code: number, file: string}}
 */
export function run(root, slug, opts = {}) {
  const post = loadPosts(root).find(p => p.slug === slug);
  if (!post) throw new SentencesError(`no post "${slug}" in config/posts.json or private/posts.json`);
  if (!post.animation) throw new SentencesError(`post "${slug}" has no animation folder`);
  const dir = join(root, post.dir || join('private', 'drafts', slug));
  const scriptFile = findScript(dir);
  if (!scriptFile) throw new SentencesError(`no narration script (narration-script.md) in ${post.dir || dir}`);
  const file = join(root, post.animation, 'narration', 'sentences.json');
  /** @type {Record<string, any>} */ const cfg = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const built = buildSentences({ script: readFileSync(scriptFile, 'utf8'), opening: /** @type {any} */ (post).opening, closing: /** @type {any} */ (post).closing, existing: cfg.sentences });
  const d = drift(built, cfg.sentences || []);
  const scenes = new Set(built.map(s => s.scene)).size;
  /** @type {string[]} */ const lines = [];
  if (opts.check) {
    lines.push(`SENTENCES ${d.drift ? 'DRIFT' : 'OK'} ${slug} · script ${built.length} sentences in ${scenes} scenes · on disk ${(cfg.sentences || []).length} · same ${d.same} · changed or new ${d.added.length} · gone ${d.removed.length} · reordered ${d.moved.length}`);
    for (const s of d.added.slice(0, 6)) lines.push(`  + ${s.id} ${s.scene}: ${s.text.slice(0, 80)}`);
    for (const s of d.removed.slice(0, 6)) lines.push(`  - ${s.id} ${s.scene}: ${s.text.slice(0, 80)}`);
    return { lines, code: d.drift ? 1 : 0, file };
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ ...cfg, sentences: built }, null, 1) + '\n');
  lines.push(`SENTENCES WROTE ${slug} · ${built.length} sentences in ${scenes} scenes · kept ${built.length - d.added.length} · new ${d.added.length} · ${file.slice(root.length + 1)}`);
  return { lines, code: 0, file };
}

/** @param {string[]} argv */
function main(argv) {
  try {
    const i = argv.indexOf('--post');
    const slug = i === -1 ? '' : argv[i + 1];
    const bad = argv.filter((a, k) => a.startsWith('--') && a !== '--post' && a !== '--check' && argv[k - 1] !== '--post');
    if (!slug || slug.startsWith('--') || bad.length) throw new SentencesError('usage: sentences.mjs --post <slug> [--check]');
    const r = run(ROOT, slug, { check: argv.includes('--check') });
    console.log(r.lines.join('\n'));
    process.exit(r.code);
  } catch (e) {
    console.error(`SENTENCES ERROR ${/** @type {Error} */ (e).message}`);
    process.exit(2);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
