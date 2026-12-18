#!/usr/bin/env node
/**
 * slop-lint — structural detector for AI-shaped prose.
 *
 * Not a style guide. It looks only for the fingerprints readers now
 * recognise, all of which are structural and countable. It cannot judge
 * whether writing is good; it can tell you whether it looks generated.
 *
 * Usage:  node tools/slop-lint.mjs drafts/wk-01/substack-post.md
 *         node tools/slop-lint.mjs drafts/wk-01/*.md
 *
 * Exit 0 = clean. Exit 1 = findings. Nothing is auto-corrected.
 */

import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

// The word lists live in config/lexicons/slop.yaml, not in code.
// SLOP_LEXICON points at another file (the tests use it).
const LEX = YAML.parse(readFileSync(process.env.SLOP_LEXICON || join(dirname(fileURLToPath(import.meta.url)), '../config/lexicons/slop.yaml'), 'utf8'));
const BANNED = LEX.banned;
// Vague abstractions that do no work. Flagged if density is high.
const ABSTRACT = LEX.abstract;
const FAILURE_MARKERS = LEX.failure_markers;
const PROTECTED_NAMES = LEX.protected_names || [];
const PACK_WORDS = LEX.pack_words || [];
const PACK_STRUCTURES = LEX.pack_structures || [];

// Text he is quoting, code, links and listed names are not his prose: phrase and word matching skips them.
// Blanked with spaces of the same length (newlines kept), so offsets and line numbers hold.
const blank = (m) => m.replace(/[^\n]/g, ' ');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function protect(text, names = PROTECTED_NAMES) {
  let out = text
    .replace(/"(?:(?!\n[ \t]*\n)[^"])*"/g, blank)
    .replace(/\u201C(?:(?!\n[ \t]*\n)[^\u201D])*\u201D/g, blank)
    .replace(/`[^`\n]*`/g, blank)
    .replace(/https?:\/\/[^\s)>\]]+/g, blank);
  for (const n of names) out = out.replace(new RegExp(esc(n), 'gi'), blank);
  return out;
}

// The linkedin-agent-skill pack's words and tells: flag only (LOW). A hit that overlaps one of the entry's
// `exceptions` (literal text, any case) is not reported.
function packFindings(prot) {
  const text = prot.replace(/[\u2018\u2019]/g, "'"); // same length; the pack's phrases use straight apostrophes
  const low = text.toLowerCase();
  const lineAt = (i) => text.slice(0, i).split('\n').length;
  const excused = (e, start, end) => (e.exceptions || []).some((x) => {
    const xl = String(x).toLowerCase().replace(/[\u2018\u2019]/g, "'");
    for (let j = low.indexOf(xl); xl && j !== -1; j = low.indexOf(xl, j + 1)) if (j < end && j + xl.length > start) return true;
    return false;
  });
  const out = [];
  for (const e of PACK_WORDS) {
    const re = new RegExp(`(?<![\\w-])${esc(e.find)}(?![\\w-])`, 'giu');
    for (const m of text.matchAll(re)) {
      if (excused(e, m.index, m.index + m[0].length)) continue;
      out.push({ sev: e.level || 'LOW', rule: 'pack-word', line: lineAt(m.index), msg: `"${e.find}" is on the pack's overused list. Try: ${e.hint}` });
    }
  }
  for (const e of PACK_STRUCTURES) {
    const flags = (e.flags || 'gimu').includes('g') ? e.flags || 'gimu' : `g${e.flags}`;
    for (const m of text.matchAll(new RegExp(e.regex, flags))) {
      if (!m[0].trim() || excused(e, m.index, m.index + m[0].length)) continue;
      out.push({ sev: e.level || 'LOW', rule: 'pack-structure', line: lineAt(m.index), msg: `${e.name}. ${e.fix}` });
    }
  }
  return out;
}

const sentences = (t) =>
  t.replace(/\n+/g, ' ')
   .split(/(?<=[.!?])\s+/)
   .map(s => s.trim())
   .filter(s => s.length > 1);

const words = (s) => s.split(/\s+/).filter(Boolean);

function lint(path) {
  const raw = readFileSync(path, 'utf8');
  const body = raw
    .split('\n')
    .filter(l => !l.startsWith('```'))
    .join('\n');
  const lower = body.toLowerCase();
  const plower = protect(body).toLowerCase(); // phrase and word matching only
  const paras = body.split(/\n\s*\n/).map(p => p.trim())
                    .filter(p => p && !p.startsWith('#') && !p.startsWith('---'));
  const sents = sentences(body.replace(/^#.*$/gm, ''));
  const findings = [];

  // 1. Banned phrases
  for (const p of BANNED) {
    let i = plower.indexOf(p);
    while (i !== -1) {
      const line = body.slice(0, i).split('\n').length;
      findings.push({ sev: 'HIGH', rule: 'banned-phrase', line, msg: `"${p}"` });
      i = plower.indexOf(p, i + 1);
    }
  }

  findings.push(...packFindings(protect(body)));

  // 2. Tricolon density — three-item lists as a rhetorical default
  const tricolons = sents.filter(s =>
    /\b\w+,\s+\w+(\s+\w+)?,\s+and\s+\w+/.test(s) ||
    /^\w[^.!?]*\.\s*\w[^.!?]*\.\s*\w[^.!?]*\.$/.test(s)
  ).length;
  if (tricolons > 2) {
    findings.push({ sev: 'MED', rule: 'tricolon-density', line: 0,
      msg: `${tricolons} three-item constructions. Break at least ${tricolons - 2} into two or four.` });
  }

  // 3. "Not X, but Y" antithesis
  const antithesis = sents.filter(s =>
    /\bnot\s+[^,.]{2,40},\s*but\b/i.test(s) ||
    /\bisn't\s+[^,.]{2,40},\s*it's\b/i.test(s) ||
    /\bit's not\s+[^,.]{2,40}\.\s*it's\b/i.test(s)
  ).length;
  if (antithesis > 1) {
    findings.push({ sev: 'MED', rule: 'antithesis-density', line: 0,
      msg: `${antithesis} "not X, but Y" constructions. Keep one at most.` });
  }

  // 4. Sentence-length variance — uniformity is the loudest tell
  const lens = sents.map(s => words(s).length);
  if (lens.length > 8) {
    const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
    const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / lens.length);
    if (sd < 6) {
      findings.push({ sev: 'HIGH', rule: 'rhythm-uniform', line: 0,
        msg: `sentence-length SD ${sd.toFixed(1)} (floor 6.0). Add a very short sentence and let one run long.` });
    }
    const shortest = Math.min(...lens);
    if (shortest > 5) {
      findings.push({ sev: 'MED', rule: 'no-short-sentence', line: 0,
        msg: `shortest sentence is ${shortest} words. Write one under 5.` });
    }
  }

  // 5. Paragraph-length uniformity
  const plens = paras.map(p => words(p).length);
  if (plens.length > 5) {
    const pm = plens.reduce((a, b) => a + b, 0) / plens.length;
    const psd = Math.sqrt(plens.reduce((a, b) => a + (b - pm) ** 2, 0) / plens.length);
    if (psd < 12) {
      findings.push({ sev: 'MED', rule: 'para-uniform', line: 0,
        msg: `paragraph-length SD ${psd.toFixed(1)} (floor 12.0). Every paragraph is the same size.` });
    }
  }

  // 6. Concrete anchors — filenames, numbers, tools, proper nouns.
  //    Document-level density floor, plus a flag for long floaty paragraphs.
  const concrete = (p) =>
    /[a-z0-9_-]+\.(mjs|js|ts|json|md|css|srt|vtt|docx|pdf|html)/i.test(p) ||
    /\b\d+\b/.test(p) ||
    /\b(?:[A-Z][a-z]{2,}|[A-Z]{2,})\b/.test(
      p.replace(/(^|[.!?"']\s*)([A-Z])/g, '$1x')
    );
  // Short paragraphs and one-line beats are exempt — they're rhythm, not argument.
  const substantive = paras.filter(p => words(p).length > 20);
  const anchored = substantive.filter(concrete).length;
  if (substantive.length >= 6) {
    const ratio = anchored / substantive.length;
    if (ratio < 0.5) {
      findings.push({ sev: 'HIGH', rule: 'anchor-density', line: 0,
        msg: `only ${anchored}/${substantive.length} substantive paragraphs carry a concrete anchor (floor 50%).` });
    }
  }
  for (const p of paras) {
    if (words(p).length > 45 && !concrete(p)) {
      const line = body.slice(0, body.indexOf(p)).split('\n').length;
      findings.push({ sev: 'MED', rule: 'floaty-paragraph', line,
        msg: `${words(p).length} words, no anchor: "${p.slice(0, 55)}..."` });
    }
  }

  // 7. Abstraction density
  let abs = 0;
  for (const a of ABSTRACT) abs += (plower.match(new RegExp(`\\b${a}\\b`, 'g')) || []).length;
  const total = words(body).length;
  const per1k = (abs / total) * 1000;
  if (per1k > 6) {
    findings.push({ sev: 'MED', rule: 'abstraction-density', line: 0,
      msg: `${abs} abstract nouns (${per1k.toFixed(1)}/1k words, ceiling 6.0).` });
  }

  // 8. Admits nothing
  const admits = FAILURE_MARKERS.some(m => lower.includes(m));
  if (!admits && words(body).length > 400) {
    findings.push({ sev: 'HIGH', rule: 'no-failure-admitted', line: 0,
      msg: 'nothing in this piece went wrong. Add one unresolved problem or it reads as marketing.' });
  }

  // 9. Every paragraph ends on a lesson
  const moralising = paras.filter(p => {
    const last = sentences(p).slice(-1)[0] || '';
    return /^(and that|that's|this is) (why|how|what|the)/i.test(last) ||
           /\b(lesson|takeaway|reminder|the point is)\b/i.test(last);
  }).length;
  if (moralising > 2) {
    findings.push({ sev: 'MED', rule: 'moralising-close', line: 0,
      msg: `${moralising} paragraphs close on a lesson. Let some just stop.` });
  }

  // 10. Em-dash aside density
  const dashes = (body.match(/—/g) || []).length;
  if (dashes / (total / 1000) > 12) {
    findings.push({ sev: 'LOW', rule: 'em-dash-density', line: 0,
      msg: `${dashes} em-dashes (${(dashes / (total / 1000)).toFixed(1)}/1k words, ceiling 12).` });
  }

  return { path, total, findings };
}

const files = process.argv.slice(2);
if (!files.length) {
  console.error('usage: node slop-lint.mjs <file.md> [...]');
  process.exit(2);
}

// Production specs (FOCA briefs, narration imports, templates) are not prose.
// They are written to a machine contract and must not be lint-shaped.
const SKIP = /^(foca-|.*-template|.*_TEMPLATE)/i;

let bad = 0;
for (const f of files) {
  if (SKIP.test(basename(f))) {
    console.log(`\n${basename(f)}  — skipped (production spec)`);
    continue;
  }
  const r = lint(f);
  const order = { HIGH: 0, MED: 1, LOW: 2 };
  r.findings.sort((a, b) => order[a.sev] - order[b.sev]);
  console.log(`\n${basename(r.path)}  (${r.total} words)`);
  if (!r.findings.length) {
    console.log('  clean');
    continue;
  }
  bad = 1;
  for (const x of r.findings) {
    const loc = x.line ? `:${x.line}` : '';
    console.log(`  [${x.sev}] ${x.rule}${loc} — ${x.msg}`);
  }
}
process.exit(bad);
