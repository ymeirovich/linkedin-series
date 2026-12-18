// @ts-check
// Purpose: R29 — the post's paragraphs stay short (limits measured from the published posts, kept in config/series.json).
// Usage: loaded by tools/ci/run.mjs; `node tools/ci/checks/teaser-paragraphs.mjs <file>…` prints each paragraph's sentences and characters.
// Output: Finding[]; in measure mode one line per paragraph.
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { extractTeaserCopy } from '../lib.mjs';

/** Sentences end at . ! ? or … followed by a space or the end (closing quotes and brackets may sit between). @param {string} par */
export function countSentences(par) {
  return par.trim() === '' ? 0 : par.split(/(?<=[.!?…])["'”’)\]]*\s+/u).filter(s => s.trim() !== '').length;
}

/** @param {string} copy @returns {{ first: string, sentences: number, chars: number }[]} */
export function paragraphStats(copy) {
  return copy.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => ({
    first: p.split(/\s+/).slice(0, 5).join(' '),
    sentences: countSentences(p),
    chars: [...p].length,
  }));
}

/** @param {string} copy @param {{ maxSentences: number, maxChars: number }} lim @returns {string[]} */
export function paragraphProblems(copy, lim) {
  const out = [];
  for (const p of paragraphStats(copy)) {
    const over = [];
    if (p.sentences > lim.maxSentences) over.push(`${p.sentences} sentences (limit ${lim.maxSentences})`);
    if (p.chars > lim.maxChars) over.push(`${p.chars} characters (limit ${lim.maxChars})`);
    if (over.length) out.push(`paragraph starting "${p.first}…" has ${over.join(' and ')}`);
  }
  return out;
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    if (!ctx.art.teaser) return [];
    const lim = ctx.series?.teaserParagraph;
    if (!lim) return [{ file: 'config/series.json', msg: 'teaserParagraph {maxSentences, maxChars} is missing' }];
    const copy = extractTeaserCopy(readFileSync(ctx.art.teaser, 'utf8'));
    return paragraphProblems(copy, lim).map(msg => ({ file: relative(ctx.root, ctx.art.teaser), msg }));
  },
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const f of process.argv.slice(2)) {
    for (const p of paragraphStats(extractTeaserCopy(readFileSync(f, 'utf8')))) console.log(`${f}\t${p.sentences} sentences\t${p.chars} chars\t${p.first}…`);
  }
}
