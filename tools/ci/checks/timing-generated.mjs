// @ts-check
// Purpose: R14 — a composition's timing file exists and a generator script that writes it sits beside it.
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[].
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/** @param {string} dir */
export function timingStatus(dir) {
  const timing = ['timing.js', 'shared/timing.js'].find(p => existsSync(join(dir, p))) || null;
  const candidates = [];
  for (const sub of ['.', 'scripts']) {
    const d = join(dir, sub);
    if (!existsSync(d)) continue;
    for (const n of readdirSync(d)) if (/\.(mjs|js)$/.test(n) && !/^scene/.test(n)) candidates.push(join(d, n));
  }
  const writesTiming = (/** @type {string} */ t) => /writeFileSync/.test(t) && /timing\.js|TIMING_JS|timing_js/i.test(t);
  const generator = candidates.find(f => writesTiming(readFileSync(f, 'utf8'))) || null;
  return { timing, generator };
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    const dir = ctx.art.composition;
    const { timing, generator } = timingStatus(dir);
    const rel = relative(ctx.root, dir);
    if (!timing) return [{ file: rel, msg: 'no timing.js or shared/timing.js' }];
    if (!generator) return [{ file: rel, msg: `${timing} has no generator script beside it (timing looks hand-set)` }];
    return [];
  },
};
