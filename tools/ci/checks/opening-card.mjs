// @ts-check
// Purpose: R34 v2 — every video opens on the problem it solves and closes on the problem and solution restated: the post entry has
//          `opening` {problem, promise} and `closing` {recap}; index.html loads shared/post.js and calls SeriesCards.opening and
//          SeriesCards.closing; the first two sentences of narration/sentences.json are the problem then the promise, the promise
//          ends within params.maxOpeningEndSec in the timing file, and the last sentence is the recap.
// Usage: loaded by tools/ci/run.mjs. Fix with: add `opening` and `closing` to the post's entry, node tools/cards.mjs --post <slug>,
//        wire index.html, node tools/narration/sentences.mjs --post <slug>, then run the narration tool.
// Output: Finding[].
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import vm from 'node:vm';
import { timingStatus } from './timing-generated.mjs';

/** @param {any} v */
const isText = v => typeof v === 'string' && v.trim() !== '';

/**
 * When the promise (the second sentence) ends: the start of the third sentence, else the end of its scene, else the total.
 * @param {{sentences?: {id: string, scene?: string}[]}} doc narration/sentences.json
 * @param {any} timing the object the timing file puts on window (beats, scenes, total)
 * @returns {number | null}
 */
export function openingEnd(doc, timing) {
  const list = (doc && doc.sentences) || [];
  if (list.length < 2 || !timing) return null;
  const beats = timing.beats || {};
  if (list[2] && typeof beats[list[2].id] === 'number') return beats[list[2].id];
  const scene = list[1].scene && timing.scenes && timing.scenes[list[1].scene];
  if (scene && typeof scene.end === 'number') return scene.end;
  return typeof timing.total === 'number' ? timing.total : null;
}

/** @param {any} t @returns {string} */
const said = t => String(t).trim();

/**
 * @param {{opening: any, closing: any, indexHtml: string, sentences: any | null, timing: any | null, maxOpeningEndSec: number}} f
 * @returns {string[]} problems; empty when the video opens and closes as required
 */
export function openingProblems(f) {
  const o = f.opening; const c = f.closing;
  const out = [];
  if (!o || !isText(o.problem) || !isText(o.promise)) out.push('the post entry has no opening {problem, promise} (config/posts.json or private/posts.json)');
  if (!c || !isText(c.recap)) out.push('the post entry has no closing {recap} (config/posts.json or private/posts.json)');
  if (out.length) return out;
  if (!/src=["']shared\/post\.js["']/.test(f.indexHtml)) out.push('index.html does not load shared/post.js');
  if (!/SeriesCards\.opening\(/.test(f.indexHtml)) out.push('index.html never calls SeriesCards.opening');
  if (!/SeriesCards\.closing\(/.test(f.indexHtml)) out.push('index.html never calls SeriesCards.closing');
  const list = f.sentences && f.sentences.sentences;
  if (!Array.isArray(list) || list.length < 3) {
    out.push('no narration/sentences.json with the problem, the promise and the recap');
    return out;
  }
  if (said(list[0].text) !== said(o.problem)) out.push(`the first narrated sentence is not the problem ("${said(list[0].text)}" vs "${said(o.problem)}")`);
  if (said(list[1].text) !== said(o.promise)) out.push(`the second narrated sentence is not the promise ("${said(list[1].text)}" vs "${said(o.promise)}")`);
  const last = list[list.length - 1];
  if (said(last.text) !== said(c.recap)) out.push(`the last narrated sentence is not the recap ("${said(last.text)}" vs "${said(c.recap)}")`);
  const end = openingEnd(f.sentences, f.timing);
  if (end === null) out.push('the timing file does not say when the promise ends');
  else if (end > f.maxOpeningEndSec) out.push(`the promise ends at ${end}s, later than ${f.maxOpeningEndSec}s`);
  return out;
}

/** The object a timing file sets on window.<global>, or null. @param {string} file @param {string} global */
function readTiming(file, global) {
  try {
    const ctx = /** @type {any} */ ({});
    ctx.window = ctx;
    vm.runInNewContext(readFileSync(file, 'utf8'), ctx);
    return ctx[global] || null;
  } catch { return null; }
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    const dir = ctx.art.composition;
    const sentencesFile = join(dir, 'narration', 'sentences.json');
    const sentences = existsSync(sentencesFile) ? JSON.parse(readFileSync(sentencesFile, 'utf8')) : null;
    const { timing } = timingStatus(dir);
    const problems = openingProblems({
      opening: ctx.post.opening,
      closing: ctx.post.closing,
      indexHtml: readFileSync(join(dir, 'index.html'), 'utf8'),
      sentences,
      timing: timing && sentences ? readTiming(join(dir, timing), sentences.timingGlobal) : null,
      maxOpeningEndSec: ctx.rule.params.maxOpeningEndSec,
    });
    return problems.map(msg => ({ file: relative(ctx.root, dir), msg }));
  },
};
