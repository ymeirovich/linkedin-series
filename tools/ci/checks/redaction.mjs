// @ts-check
// Purpose: R02 — report customer, colleague, tenant and internal identifiers. The list is private
//          (private/redaction.json or the REDACTION_PATTERNS_JSON secret). Reports only; never edits.
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[] with file and line (the label, never the matched text).
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { compositionFiles, lineOf, loadRedactionPatterns } from '../lib.mjs';

/** @param {string} text @param {{label: string, regex: string, flags: string}[]} patterns */
export function findHits(text, patterns) {
  const hits = [];
  for (const p of patterns) {
    const re = new RegExp(p.regex, p.flags.includes('g') ? p.flags : `${p.flags}g`);
    for (const m of text.matchAll(re)) hits.push({ label: p.label, match: m[0], line: lineOf(text, m.index ?? 0) });
  }
  return hits;
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    const patterns = loadRedactionPatterns(ctx.root);
    if (!patterns) return [{ msg: 'no redaction patterns available (private/redaction.json or REDACTION_PATTERNS_JSON)' }];
    /** @type {string[]} */
    const files = [];
    for (const k of ctx.rule.applies_to) {
      if (!ctx.art[k]) continue;
      if (k === 'composition') files.push(...compositionFiles(ctx.art[k]));
      else files.push(ctx.art[k]);
    }
    return files.flatMap(f =>
      findHits(readFileSync(f, 'utf8'), patterns).map(h => ({
        file: relative(ctx.root, f), line: h.line, msg: h.label,
      })));
  },
};
