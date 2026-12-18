// @ts-check
// Purpose: R31 — a quotation in the LinkedIn post or the article appears word for word in one of the post's evidence files.
//          A quoted span is text between straight or curly double quotes inside one paragraph; spans under 4 words (scare
//          quotes, labels) and quotes inside code spans are ignored. Compared after whitespace and quote-mark normalisation only.
// Usage: loaded by tools/ci/run.mjs. Evidence files are listed per post in config/posts.json (same handling as R07).
// Output: Finding[] with file and line.
import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { articleBody, extractTeaserCopy, lineOf } from '../lib.mjs';

export const MIN_WORDS = 4;

/** Whitespace runs to one space, curly quotes to straight, trimmed. @param {string} s */
export function normalise(s) {
  return s.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
}

/**
 * Quoted spans of MIN_WORDS words or more. @param {string} text @returns {string[]} each span without its quote marks
 */
export function quotedSpans(text) {
  const clean = text.replace(/`[^`\n]*`/g, m => ' '.repeat(m.length));
  const found = [
    ...clean.matchAll(/"((?:(?!\n[ \t]*\n)[^"])+)"/g),
    ...clean.matchAll(/\u201C((?:(?!\n[ \t]*\n)[^\u201D])+)\u201D/g),
  ].map(m => m[1]);
  return found.filter(q => q.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length >= MIN_WORDS);
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    const out = [];
    const missing = ctx.art.evidence.filter((/** @type {string} */ e) => !existsSync(e));
    const allPrivate = missing.length > 0 && missing.length === ctx.art.evidence.length &&
      missing.every((/** @type {string} */ e) => relative(ctx.root, e).startsWith('private/'));
    if (allPrivate) return [{ level: 'LOW', msg: 'evidence is private and not in this checkout; quotes are checked before publishing' }];
    for (const e of missing) out.push({ msg: `evidence file missing: ${relative(ctx.root, e)}` });
    if (ctx.art.evidence.length === 0) out.push({ msg: 'post lists no evidence files in config/posts.json' });
    const evidence = normalise(ctx.art.evidence.filter((/** @type {string} */ e) => existsSync(e))
      .map((/** @type {string} */ e) => readFileSync(e, 'utf8')).join('\n'));
    for (const k of ctx.rule.applies_to) {
      if (!ctx.art[k]) continue;
      const md = readFileSync(ctx.art[k], 'utf8');
      const file = relative(ctx.root, ctx.art[k]);
      const text = k === 'teaser' ? extractTeaserCopy(md) : articleBody(md);
      for (const q of quotedSpans(text)) {
        if (evidence.includes(normalise(q))) continue;
        out.push({ file, line: lineOf(md, Math.max(0, md.indexOf(q))), msg: `quote "${q.length > 70 ? q.slice(0, 70) + '…' : q}" is not word for word in the evidence files` });
      }
    }
    return out;
  },
};
