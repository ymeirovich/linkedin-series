// @ts-check
// Purpose: R34 — every video opens on the title card with a spoken value proposition: the post entry has `opening`
//          {title, promise}, index.html loads shared/post.js and calls SeriesCards.opening, the first sentence of
//          narration/sentences.json is the promise, and it ends within params.maxPromiseEndSec in the timing file.
// Usage: loaded by tools/ci/run.mjs. Fix with: add `opening` to the post's entry, node tools/cards.mjs --post <slug>,
//        wire index.html, make the narration's first sentence the promise, then run the narration tool.
// Output: Finding[].
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import vm from 'node:vm';
import { timingStatus } from './timing-generated.mjs';

/** @param {any} v */
const isText = v => typeof v === 'string' && v.trim() !== '';

/**
 * When the first sentence ends: the start of the second sentence, else the end of its scene, else the total.
 * @param {{sentences?: {id: string, scene?: string}[]}} doc narration/sentences.json
 * @param {any} timing the object the timing file puts on window (beats, scenes, total)
 * @returns {number | null}
 */
export function firstSentenceEnd(doc, timing) {
  const list = (doc && doc.sentences) || [];
  if (!list.length || !timing) return null;
  const beats = timing.beats || {};
  if (list[1] && typeof beats[list[1].id] === 'number') return beats[list[1].id];
  const scene = list[0].scene && timing.scenes && timing.scenes[list[0].scene];
  if (scene && typeof scene.end === 'number') return scene.end;
  return typeof timing.total === 'number' ? timing.total : null;
}

/**
 * @param {{opening: any, indexHtml: string, sentences: any | null, timing: any | null, maxPromiseEndSec: number}} f
 * @returns {string[]} problems; empty when the video opens as required
 */
export function openingProblems(f) {
  const o = f.opening;
  if (!o || !isText(o.title) || !isText(o.promise)) return ['the post entry has no opening {title, promise} (config/posts.json or private/posts.json)'];
  const out = [];
  if (!/src=["']shared\/post\.js["']/.test(f.indexHtml)) out.push('index.html does not load shared/post.js');
  if (!/SeriesCards\.opening\(/.test(f.indexHtml)) out.push('index.html never calls SeriesCards.opening');
  const list = f.sentences && f.sentences.sentences;
  if (!Array.isArray(list) || !list.length) {
    out.push('no narration/sentences.json with a first sentence');
    return out;
  }
  if (String(list[0].text).trim() !== o.promise.trim()) out.push(`the first narrated sentence is not the promise ("${String(list[0].text).trim()}" vs "${o.promise.trim()}")`);
  const end = firstSentenceEnd(f.sentences, f.timing);
  if (end === null) out.push('the timing file does not say when the first sentence ends');
  else if (end > f.maxPromiseEndSec) out.push(`the promise ends at ${end}s, later than ${f.maxPromiseEndSec}s`);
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
      indexHtml: readFileSync(join(dir, 'index.html'), 'utf8'),
      sentences,
      timing: timing && sentences ? readTiming(join(dir, timing), sentences.timingGlobal) : null,
      maxPromiseEndSec: ctx.rule.params.maxPromiseEndSec,
    });
    return problems.map(msg => ({ file: relative(ctx.root, dir), msg }));
  },
};
