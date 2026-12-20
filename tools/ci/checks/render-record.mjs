// @ts-check
// Purpose: R17 — the rendered video was verified (frame 0 and last frame are not blank, audio present, duration in range)
//          and was rendered from the composition as it is now (composition hash matches), and a hyperframes post's
//          record shows a passing `hyperframes check`. A record with no `renderer` field predates that gate and is judged as before.
// Usage: loaded by tools/ci/run.mjs. The record is written by tools/ci/render-record.mjs after a render.
// Output: Finding[].
import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { compositionHash } from '../lib.mjs';

/**
 * @param {any} rec the parsed render-record.json
 * @param {string|null} currentHash composition hash now, or null when there is no composition
 * @param {{minSec: number, maxSec: number}} p
 */
export function judgeRecord(rec, currentHash, p) {
  const out = [];
  for (const k of ['video', 'sha256', 'durationSec', 'compositionSha256', 'checks']) if (rec[k] === undefined) out.push(`record has no ${k}`);
  if (out.length) return out;
  if (currentHash && rec.compositionSha256 !== currentHash) out.push('composition changed since this render: render again');
  if (rec.renderer === 'hyperframes' && rec.checks.hyperframesCheck !== true) out.push('hyperframes check did not pass for this render');
  for (const [k, v] of Object.entries(rec.checks)) if (v !== true && k !== 'hyperframesCheck') out.push(`render check failed: ${k}`);
  if (rec.durationSec < p.minSec || rec.durationSec > p.maxSec) out.push(`duration ${rec.durationSec}s outside ${p.minSec}-${p.maxSec}s`);
  return out;
}

/**
 * R17's limits for one post: a post's own `video_max_sec` (validated in lib.mjs, at most the ceiling) replaces params.maxSec.
 * @param {{minSec: number, maxSec: number}} params @param {any} post
 */
export function limitsFor(params, post) {
  const own = post && post.video_max_sec;
  return typeof own === 'number' ? { ...params, maxSec: own } : params;
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    const file = relative(ctx.root, ctx.art.render);
    if (!existsSync(ctx.art.render)) return [{ file, msg: 'no render record (run tools/ci/render-record.mjs after rendering)' }];
    const rec = JSON.parse(readFileSync(ctx.art.render, 'utf8'));
    const hash = ctx.art.composition ? compositionHash(ctx.art.composition) : null;
    return judgeRecord(rec, hash, limitsFor(ctx.rule.params, ctx.post)).map(msg => ({ file, msg }));
  },
};
