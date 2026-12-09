// @ts-check
// Purpose: R15 — the composition ends on the shared closing card: its copy of series-cards.js matches
//          animation/shared/series-cards.js, its series.js matches config/series.json, and index.html loads both
//          and calls SeriesCards.closing.
// Usage: loaded by tools/ci/run.mjs. Fix every finding with: node tools/cards.mjs --post <slug>, then wire index.html.
// Output: Finding[].
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { CARDS_SOURCE, seriesJs } from '../../cards.mjs';

/**
 * @param {{source: string, copy: string|null, seriesFile: string|null, expectedSeries: string, indexHtml: string}} f
 * @returns {string[]}
 */
export function closingCardProblems(f) {
  const out = [];
  if (f.copy === null) out.push('no shared/series-cards.js');
  else if (f.copy !== f.source) out.push('shared/series-cards.js is an old copy');
  if (f.seriesFile === null) out.push('no shared/series.js');
  else if (f.seriesFile !== f.expectedSeries) out.push('shared/series.js does not match config/series.json');
  if (!/src=["']shared\/series\.js["']/.test(f.indexHtml) || !/src=["']shared\/series-cards\.js["']/.test(f.indexHtml)) {
    out.push('index.html does not load shared/series.js and shared/series-cards.js');
  }
  if (!/SeriesCards\.closing\(/.test(f.indexHtml)) out.push('index.html never calls SeriesCards.closing');
  return out;
}

/** @param {string} p */
const readOrNull = p => (existsSync(p) ? readFileSync(p, 'utf8') : null);

export default {
  /** @param {any} ctx */
  run(ctx) {
    const dir = ctx.art.composition;
    const problems = closingCardProblems({
      source: readFileSync(join(ctx.root, CARDS_SOURCE), 'utf8'),
      copy: readOrNull(join(dir, 'shared', 'series-cards.js')),
      seriesFile: readOrNull(join(dir, 'shared', 'series.js')),
      expectedSeries: seriesJs(ctx.series),
      indexHtml: readFileSync(join(dir, 'index.html'), 'utf8'),
    });
    const fix = `run node tools/cards.mjs --post ${ctx.post.slug}`;
    return problems.map(p => ({ file: relative(ctx.root, dir), msg: `${p} (${fix})` }));
  },
};
