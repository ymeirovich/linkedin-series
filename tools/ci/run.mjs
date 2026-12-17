// @ts-check
// Purpose: series CI. First checks that every rule in rules.yaml has a working home, then runs each rule against each post.
// Usage: node tools/ci/run.mjs [--post <slug>]
//        exit 1 when a rule has no home, pack.answers.yaml fails the readiness gate, regen --check or coverage --strict, the vocabulary, waivers or post records are inconsistent, or a post whose status is enforced
//        (config/series.json enforcedStatuses) has a HIGH finding and no unexpired waiver (config/waivers.json).
// Output: at most 20 summary lines; the full report goes to reports/ci-report.md.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkFixtures } from './fixtures.mjs';
import {
  artifactsFor, formatOf, gateFor, loadPosts, loadRules, loadSeries, loadVocabulary, loadWaivers, missingRequired, pastReview, presentKinds,
  sha256File, validatePosts, validateRules, validateVocabulary, validateWaivers,
} from './lib.mjs';
import { loadSlots, validateSlots } from '../readiness/readiness.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHECKS = join(ROOT, 'tools/ci/checks');

/** Problems in config/readiness/ slot files (an unreadable file is a problem too). @param {string} root @returns {string[]} */
function slotProblems(root) {
  try { return validateSlots(loadSlots(root, [])); } catch (e) { return [`config/readiness: ${/** @type {Error} */ (e).message}`]; }
}

/**
 * The readiness checks, run through the CLI as child processes (exit codes only, plus the CLI's own problem lines): the gate on
 * pack.answers.yaml, regen --check and coverage --strict. A missing answers file is a problem too. Where private/ is absent the gate gives notes and still passes.
 * @param {string} root @returns {string[]}
 */
function readinessProblems(root) {
  if (!existsSync(join(root, 'pack.answers.yaml'))) return ['readiness: pack.answers.yaml not found (npm run ready -- init, answer, waive)'];
  const cli = join(root, 'tools/readiness/readiness.mjs');
  /** @type {[string, string[], RegExp][]} */
  const runs = [
    ['gate', ['pack.answers.yaml'], /^(READINESS |\| (?!Slot |---))/],
    ['regen --check', ['regen', '--check'], /^(DIFF|REGEN)/],
    ['coverage --strict', ['coverage', '--strict'], /^(UNCOVERED|COVERAGE)/],
  ];
  const problems = [];
  for (const [name, args, keep] of runs) {
    const r = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
    if (r.status === 0) continue;
    const lines = [...r.stdout.split('\n').filter(l => keep.test(l)), ...r.stderr.split('\n').filter(l => l.trim())];
    problems.push(`readiness ${name}: exit ${r.status}${r.error ? ` (${r.error.message})` : ''}`, ...lines.slice(0, 8).map(l => `  ${l}`));
  }
  return problems;
}

/** Human touches logged for a post in hitl_log.tsv (column 4 is the count). @param {string} root @param {string} slug */
function hitlTouches(root, slug) {
  const f = join(root, 'hitl_log.tsv');
  if (!existsSync(f)) return 0;
  const [, ...rows] = readFileSync(f, 'utf8').trim().split('\n');
  return rows.map(r => r.split('\t')).filter(c => c[1] === slug).reduce((n, c) => n + (Number(c[3]) || 0), 0);
}

/**
 * Judged rules pass only with a passing entry whose rubric hash matches the rubric file as it is now.
 * @param {any} rule @param {any} art @param {string} root
 */
function judgedFindings(rule, art, root) {
  const rubricSha = sha256File(join(root, rule.rubric));
  if (!existsSync(art.judgeRecord)) return [{ msg: 'not judged yet (tools/ci/judge-record.mjs)' }];
  const rec = JSON.parse(readFileSync(art.judgeRecord, 'utf8'));
  const e = (rec.entries || []).find((/** @type {any} */ x) => x.rule === rule.id);
  if (!e) return [{ msg: 'not judged yet (tools/ci/judge-record.mjs)' }];
  if (e.rubricSha256 !== rubricSha) return [{ msg: 'rubric changed since this was judged: judge again' }];
  if (e.pass !== true) return [{ msg: `judged as failing: ${e.note || 'no note'}` }];
  return [];
}

async function main() {
  const argPost = process.argv.includes('--post') ? process.argv[process.argv.indexOf('--post') + 1] : null;
  const series = loadSeries(ROOT);
  const rules = loadRules(ROOT);
  const vocab = loadVocabulary(ROOT);
  const allPosts = loadPosts(ROOT);
  const waivers = loadWaivers(ROOT);
  const today = new Date().toISOString().slice(0, 10);
  const readiness = readinessProblems(ROOT);
  const problems = [
    ...validateVocabulary(vocab),
    ...validateRules(rules, ROOT, CHECKS, vocab),
    ...validateWaivers(waivers, allPosts),
    ...slotProblems(ROOT),
    ...validatePosts(allPosts, series),
    ...allPosts.filter(p => !Object.hasOwn(vocab.formats, formatOf(p, vocab))).map(p => `${p.slug}: unknown format "${formatOf(p, vocab)}" (config/formats/)`),
  ];
  const lines = [];
  const report = ['# Series CI report', ''];
  const tiers = { auto: 0, listed: 0, ask: 0 };
  for (const r of rules) tiers[r.tier]++;

  if (readiness.length) {
    console.log(`FAIL readiness: ${readiness.filter(l => !l.startsWith('  ')).length}`);
    for (const p of readiness.slice(0, 15)) console.log(`  ${p}`);
  }
  if (problems.length) {
    console.log(`FAIL rules without a working home: ${problems.length}`);
    for (const p of problems.slice(0, 15)) console.log(`  ${p}`);
  }
  if (readiness.length || problems.length) process.exit(1);
  lines.push(`rules ${rules.length}: auto ${tiers.auto} · listed for veto ${tiers.listed} · ask (cards) ${tiers.ask} — every rule has a home`);

  const fx = await checkFixtures(rules, ROOT, CHECKS, series, vocab);
  if (fx.problems.length) {
    console.log(`FAIL rule fixtures: ${fx.problems.length}`);
    for (const p of fx.problems.slice(0, 15)) console.log(`  ${p}`);
    process.exit(1);
  }
  lines.push(`fixtures: ${fx.covered} of ${fx.total} script/render rules — all behave`);

  const stale = pastReview(rules, today);
  if (stale.length) {
    lines.push(`MED ${stale.length} rule(s) past their review date: ${stale.map(r => r.id).join(', ')}`);
    report.push('## Rules', '', '| Level | Rule | Theme | Finding |', '|---|---|---|---|');
    for (const r of stale) report.push(`| MED | ${r.id} | ${r.theme} | rule ${r.id} is past its review date (${r.review_by}) |`);
    report.push('');
  }

  /** @type {Record<string, any>} */
  const modules = {};
  for (const r of rules) if (r.check && !modules[r.check]) modules[r.check] = (await import(pathToFileURL(join(CHECKS, `${r.check}.mjs`)).href)).default;

  let failed = false;
  const posts = allPosts.filter(p => !argPost || p.slug === argPost);
  if (argPost && posts.length === 0) { console.log(`no post "${argPost}" in config/posts.json`); process.exit(1); }

  for (const post of posts) {
    const art = artifactsFor(ROOT, post, vocab);
    const format = formatOf(post, vocab);
    const { enforced, waived, waiver } = gateFor(post, series, waivers, today);
    /** @type {{rule: string, theme: string, level: string, file?: string, line?: number, msg: string}[]} */
    const findings = [];
    let evaluated = 0;
    let clean = 0;

    if (enforced) {
      for (const k of missingRequired(art, format, vocab)) findings.push({ rule: '-', theme: 'complete post', level: 'HIGH', msg: `missing ${k}` });
    }

    for (const rule of rules) {
      if (rule.type === 'card') continue;
      if (rule.formats && !rule.formats.includes(format)) continue;
      const kinds = presentKinds(art, rule.applies_to, vocab);
      if (kinds.length === 0) continue;
      evaluated++;
      let raw;
      try {
        raw = rule.type === 'judged' ? judgedFindings(rule, art, ROOT) : modules[rule.check].run({ root: ROOT, post, art, rule, series });
      } catch (e) {
        raw = [{ level: 'HIGH', msg: `check crashed: ${/** @type {Error} */ (e).message}` }];
      }
      if (raw.length === 0) clean++;
      for (const f of raw) findings.push({ rule: rule.id, theme: rule.theme, level: f.level || rule.level, file: f.file, line: f.line, msg: f.msg });
    }

    const count = (/** @type {string} */ l) => findings.filter(f => f.level === l).length;
    const high = count('HIGH');
    const gate = waived ? `WAIVED until ${waiver?.review_by} (${waiver?.reason})` : enforced ? (high ? 'FAIL' : 'PASS') : `not enforced (${post.status})`;
    if (enforced && !waived && high) failed = true;
    const touches = hitlTouches(ROOT, post.slug);
    lines.push(`${post.slug.padEnd(15)} HIGH ${high} · MED ${count('MED')} · LOW ${count('LOW')} · rules clean ${clean}/${evaluated} · human touches ${touches} · gate ${gate}`);

    report.push(`## ${post.slug} — ${post.title}`, '', `Status: ${post.status} · gate: ${gate} · rules clean ${clean}/${evaluated} · human touches ${touches}`, '');
    if (findings.length) {
      report.push('| Level | Rule | Theme | Where | Finding |', '|---|---|---|---|---|');
      const order = { HIGH: 0, MED: 1, LOW: 2 };
      findings.sort((a, b) => order[a.level] - order[b.level] || a.rule.localeCompare(b.rule));
      for (const f of findings) {
        const where = f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '';
        report.push(`| ${f.level} | ${f.rule} | ${f.theme} | ${where} | ${f.msg.replace(/\|/g, '\\|')} |`);
      }
    } else report.push('No findings.');
    report.push('');
  }

  mkdirSync(join(ROOT, 'reports'), { recursive: true });
  writeFileSync(join(ROOT, 'reports/ci-report.md'), report.join('\n'));
  lines.push('report: reports/ci-report.md');
  for (const l of lines.slice(0, 20)) console.log(l);
  process.exit(failed ? 1 : 0);
}

main();
