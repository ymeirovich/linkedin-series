// @ts-check
// Purpose: a review page for a post's narration, built from files only (no model session): per scene, each sentence's id,
//          start time, duration, text, `say`, `stress` and a link to its clip; and the whole narration.wav.
//          The operator reads the text and listens to the audio before anything is composed or rendered.
// Usage:   node tools/narration/review.mjs --post <slug>      (npm run review -- --post <slug>)
// Output:  <post.dir>/narration-review.md and <post.dir>/narration-review.html (plain HTML, opens from disk; both regenerated on demand).
//          One line on stdout. Exit 0 written, 2 error.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { loadPosts } from '../ci/lib.mjs';
import { clipFile, clipSeconds, loadSettings } from './narrate.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** An input problem the caller can fix; the shell turns it into exit 2. */
export class ReviewError extends Error {}

/** @typedef {{id: string, scene: string, text: string, say: string, stress: string[], start: number | null, seconds: number | null, clip: string | null}} Row */

/** @param {string} s @returns {string} */
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** @param {string} s @returns {string} a URL path with its characters escaped */
const url = s => s.split('/').map(encodeURIComponent).join('/');
/** @param {number | null} n @returns {string} */
const sec = n => (n === null ? '–' : `${n.toFixed(2)} s`);

/**
 * The rows of the review, in narration order, from sentences.json, the timing and the clip files.
 * @param {{sentences: any[], timing: any | null, clipOf: (s: any) => string | null, secondsOf: (file: string) => number, from: string}} f
 *   clipOf: the clip file of a sentence, null when none; from: the folder the review files are written to (links are relative to it)
 * @returns {Row[]}
 */
export function rows(f) {
  return f.sentences.map(s => {
    const file = f.clipOf(s);
    const start = f.timing && f.timing.beats && typeof f.timing.beats[s.id] === 'number' ? f.timing.beats[s.id] : null;
    return {
      id: s.id, scene: s.scene, text: s.text,
      say: s.say && s.say !== s.text ? s.say : '',
      stress: Array.isArray(s.stress) ? s.stress : [],
      start,
      seconds: file ? f.secondsOf(file) : null,
      clip: file ? relative(f.from, file).split('\\').join('/') : null,
    };
  });
}

/** @param {Row[]} list @returns {Map<string, Row[]>} scenes in order */
function byScene(list) {
  /** @type {Map<string, Row[]>} */ const m = new Map();
  for (const r of list) m.set(r.scene, [...(m.get(r.scene) || []), r]);
  return m;
}

/** @param {{slug: string, rows: Row[], wav: string | null, total: number | null}} m @returns {string} markdown */
export function renderMarkdown(m) {
  const out = [`# Narration review: ${m.slug}`, '',
    `${m.rows.length} sentences${m.total !== null ? ` · ${sec(m.total)}` : ''}. Read the text, listen to each clip, then compose and render.`, ''];
  if (m.wav) out.push(`Whole narration: [narration.wav](${url(m.wav)})`, '');
  for (const [scene, list] of byScene(m.rows)) {
    out.push(`## ${scene}`, '', '| id | start | length | text | say | stress | clip |', '| --- | --- | --- | --- | --- | --- | --- |');
    for (const r of list) {
      const cell = (/** @type {string} */ t) => t.replace(/\|/g, '\\|');
      out.push(`| ${r.id} | ${sec(r.start)} | ${sec(r.seconds)} | ${cell(r.text)} | ${cell(r.say)} | ${cell(r.stress.join(', '))} | ${r.clip ? `[${r.clip.split('/').pop()}](${url(r.clip)})` : 'not narrated yet'} |`);
    }
    out.push('');
  }
  return out.join('\n');
}

/** @param {{slug: string, rows: Row[], wav: string | null, total: number | null}} m @returns {string} a self-contained HTML page */
export function renderHtml(m) {
  const body = [];
  for (const [scene, list] of byScene(m.rows)) {
    body.push(`<h2>${esc(scene)}</h2>`, '<table><tr><th>id</th><th>start</th><th>length</th><th>text</th><th>say</th><th>stress</th><th>audio</th></tr>');
    for (const r of list) {
      body.push(`<tr><td>${esc(r.id)}</td><td>${sec(r.start)}</td><td>${sec(r.seconds)}</td><td>${esc(r.text)}</td><td>${esc(r.say)}</td><td>${esc(r.stress.join(', '))}</td>` +
        `<td>${r.clip ? `<audio controls preload="none" src="${esc(url(r.clip))}"></audio>` : 'not narrated yet'}</td></tr>`);
    }
    body.push('</table>');
  }
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Narration review: ${esc(m.slug)}</title>
<style>body{font:16px/1.4 system-ui,sans-serif;margin:2rem auto;max-width:1100px;padding:0 1rem}table{border-collapse:collapse;width:100%;margin-bottom:1.5rem}
th,td{border:1px solid #ccc;padding:.4rem .6rem;text-align:left;vertical-align:top}th{background:#f3f3f3}td:nth-child(4){width:38%}audio{width:220px}</style></head><body>
<h1>Narration review: ${esc(m.slug)}</h1>
<p>${m.rows.length} sentences${m.total !== null ? ` · ${sec(m.total)}` : ''}. Read the text, listen to each clip, then compose and render.</p>
${m.wav ? `<p>Whole narration: <audio controls preload="none" src="${esc(url(m.wav))}"></audio></p>` : '<p>No narration.wav yet.</p>'}
${body.join('\n')}
</body></html>
`;
}

/** @param {string} file @param {string} global @returns {any} the object a timing file puts on window, or null */
function readTiming(file, global) {
  if (!existsSync(file)) return null;
  try { const w = /** @type {any} */ ({}); vm.runInNewContext(readFileSync(file, 'utf8'), { window: w }); return w[global] || null; } catch { return null; }
}

/** @param {string} root @param {string} slug @returns {{lines: string[], md: string, html: string}} */
export function run(root, slug) {
  const post = loadPosts(root).find(p => p.slug === slug);
  if (!post) throw new ReviewError(`no post "${slug}" in config/posts.json or private/posts.json`);
  if (!post.animation) throw new ReviewError(`post "${slug}" has no animation folder`);
  const anim = join(root, post.animation);
  const sf = join(anim, 'narration', 'sentences.json');
  if (!existsSync(sf)) throw new ReviewError(`no ${post.animation}/narration/sentences.json; run: npm run sentences -- --post ${slug}`);
  const cfg = JSON.parse(readFileSync(sf, 'utf8'));
  const settings = loadSettings(cfg);
  const outDir = join(root, post.dir || join('private', 'drafts', slug));
  const timing = readTiming(join(anim, 'timing.js'), settings.timingGlobal);
  const list = rows({
    sentences: cfg.sentences, timing, from: outDir, secondsOf: clipSeconds,
    clipOf: s => { const f = clipFile(anim, s, settings); return existsSync(f) ? f : null; },
  });
  const wavFile = join(anim, 'narration.wav');
  const model = { slug, rows: list, wav: existsSync(wavFile) ? relative(outDir, wavFile).split('\\').join('/') : null, total: timing && typeof timing.total === 'number' ? timing.total : null };
  const md = join(outDir, 'narration-review.md'); const html = join(outDir, 'narration-review.html');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(md, renderMarkdown(model));
  writeFileSync(html, renderHtml(model));
  const heard = list.filter(r => r.clip).length;
  return { lines: [`REVIEW WROTE ${slug} · ${list.length} sentences · ${heard} with audio · ${relative(root, md)} · ${relative(root, html)}`], md, html };
}

/** @param {string[]} argv */
function main(argv) {
  try {
    const i = argv.indexOf('--post'); const slug = i === -1 ? '' : argv[i + 1];
    if (!slug || slug.startsWith('--') || argv.length !== 2) throw new ReviewError('usage: review.mjs --post <slug>');
    console.log(run(ROOT, slug).lines.join('\n'));
  } catch (e) {
    console.error(`REVIEW ERROR ${/** @type {Error} */ (e).message}`);
    process.exit(2);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
