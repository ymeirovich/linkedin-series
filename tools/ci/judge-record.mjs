// @ts-check
// Purpose: record the result of a judged rule (a model scored the post against the rule's rubric) in the post's
//          judge-record.json, stamped with the rubric's hash so a rubric change forces a new judgement.
// Usage: node tools/ci/judge-record.mjs --post <slug> --rule <R19> --pass <true|false> --model <name> [--note "<reason>"]
// Output: <post dir>/judge-record.json; one summary line.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPosts, loadRules, sha256File } from './lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Replace or add the entry for one rule. @param {{entries?: any[]}} rec @param {any} entry */
export function upsertEntry(rec, entry) {
  const entries = (rec.entries || []).filter(e => e.rule !== entry.rule);
  entries.push(entry);
  entries.sort((a, b) => a.rule.localeCompare(b.rule));
  return { entries };
}

function arg(/** @type {string} */ name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1];
}

function main() {
  const slug = arg('--post'); const ruleId = arg('--rule'); const pass = arg('--pass'); const model = arg('--model');
  if (!slug || !ruleId || !pass || !model) {
    console.log('usage: node tools/ci/judge-record.mjs --post <slug> --rule <id> --pass <true|false> --model <name> [--note "..."]');
    process.exit(2);
  }
  const post = loadPosts(ROOT).find(p => p.slug === slug);
  const rule = loadRules(ROOT).find(r => r.id === ruleId);
  if (!post) { console.log(`no post "${slug}"`); process.exit(2); }
  if (!rule || rule.type !== 'judged' || !rule.rubric) { console.log(`${ruleId} is not a judged rule`); process.exit(2); }
  const file = join(ROOT, post.dir, 'judge-record.json');
  const rec = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const next = upsertEntry(rec, {
    rule: rule.id, rubric: rule.rubric, rubricSha256: sha256File(join(ROOT, rule.rubric)),
    pass: pass === 'true', model, note: arg('--note') || '', judgedAt: new Date().toISOString(),
  });
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`${post.dir}/judge-record.json · ${rule.id} ${pass === 'true' ? 'pass' : 'FAIL'}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
