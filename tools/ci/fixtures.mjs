// @ts-check
// Purpose: prove every script/render rule's check works: run it against a pass fixture (no findings) and a fail
//          fixture (fires at the rule's level, for the intended reason).
// Usage: node tools/ci/fixtures.mjs        (also called by tools/ci/run.mjs before the posts are checked)
//        exit 1 when a fixture misbehaves.
// Output: one line per rule that carries fixtures (`R03 pass ok · fail ok`) and a total line, at most 20 lines.
//
// FIXTURE CONTRACT (SER-T0b2 and SER-T0b3 build fixtures to this)
//  - rules.yaml carries `fixtures: {pass: tools/ci/fixtures/<RID>/pass, fail: tools/ci/fixtures/<RID>/fail}`, paths
//    relative to the repo root. Each is a DIRECTORY laid out like a post folder, so `artifactsFor` finds it:
//    linkedin-teaser.md, substack-post.md, narration-script.md, a composition in animation/ (with index.html), a
//    render record at animation/render-record.json, evidence files anywhere inside.
//  - Optional fixture.json in each directory:
//      format   a name from config/formats/ (default: the rule's first `formats` entry, else the default format)
//      evidence paths relative to the fixture directory
//      env      environment variables set only while the check runs, then restored (R02 gets a synthetic pattern
//               through REDACTION_PATTERNS_JSON this way, never the private list)
//      post     extra fields of the post record the fixture stands for (R34 reads `opening` from the post entry)
//      expect   a substring; REQUIRED in every fail fixture, so it proves the check fires for the intended reason
//  - Pass: the check returns no findings at all. Fail: at least one finding whose level (`f.level || rule.level`)
//    equals the rule's level AND whose `msg` contains `expect`. A check that throws is a fixture problem.
//  - A fixture holding none of the rule's `applies_to` kinds (as presentKinds in lib.mjs counts them: render counts
//    as present when animation/ has an index.html), or in a format the rule does not cover, is a problem: it would test nothing.
//  - Rules without `fixtures` are skipped (they count in `total` only); T0b3 makes fixtures required.
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { artifactsFor, defaultVocabulary, loadRules, loadSeries, presentKinds } from './lib.mjs';

/** @typedef {import('./lib.mjs').Rule} Rule */
/** @typedef {import('./lib.mjs').Post} Post */
/** @typedef {import('./lib.mjs').Vocabulary} Vocabulary */

/** @param {Rule} rule */
const isCheckRule = rule => rule.type === 'script' || rule.type === 'render';

/**
 * fixture.json of a fixture directory, validated. Throws with a readable message when it is malformed.
 * @param {string} dirAbs @param {Vocabulary} vocab @returns {{format?: string, evidence?: string[], env?: Record<string, string>, expect?: string, post?: Record<string, any>}}
 */
function readFixtureConfig(dirAbs, vocab) {
  const file = join(dirAbs, 'fixture.json');
  if (!existsSync(file)) return {};
  let cfg;
  try { cfg = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`fixture.json is not valid JSON (${/** @type {Error} */ (e).message})`); }
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error('fixture.json must be an object');
  if (cfg.format !== undefined && !Object.hasOwn(vocab.formats, cfg.format)) throw new Error(`fixture.json: unknown format "${cfg.format}"`);
  if (cfg.evidence !== undefined && !(Array.isArray(cfg.evidence) && cfg.evidence.every((/** @type {any} */ e) => typeof e === 'string'))) throw new Error('fixture.json: evidence must be a list of paths');
  if (cfg.env !== undefined && !(cfg.env && typeof cfg.env === 'object' && Object.values(cfg.env).every(v => typeof v === 'string'))) throw new Error('fixture.json: env must map names to strings');
  if (cfg.expect !== undefined && typeof cfg.expect !== 'string') throw new Error('fixture.json: expect must be a string');
  if (cfg.post !== undefined && !(cfg.post && typeof cfg.post === 'object' && !Array.isArray(cfg.post))) throw new Error('fixture.json: post must be an object');
  return cfg;
}

/**
 * The Post a fixture directory stands for.
 * @param {string} root @param {string} dir fixture directory (relative to root, or absolute) @param {Rule} rule @param {Vocabulary} [vocab]
 * @returns {Post}
 */
export function fixturePost(root, dir, rule, vocab = defaultVocabulary()) {
  const dirAbs = resolve(root, dir);
  const cfg = readFixtureConfig(dirAbs, vocab);
  const rel = relative(root, dirAbs);
  /** @type {Post} */
  const post = {
    slug: `fixture-${rule.id}-${basename(dirAbs)}`,
    title: `fixture ${rule.id} ${basename(dirAbs)}`,
    status: 'draft',
    dir: rel,
    format: cfg.format || (rule.formats && rule.formats[0]) || vocab.defaultFormat,
    evidence: (cfg.evidence || []).map(e => join(rel, e)),
    ...(cfg.post || {}),
  };
  if (existsSync(join(dirAbs, 'animation'))) post.animation = join(rel, 'animation');
  return post;
}

/**
 * Run one side of a rule's fixtures. @returns {Promise<string[]>} problems, without the prefix
 * @param {Rule} rule @param {'pass'|'fail'} side @param {string} root @param {string} checksDir @param {any} series @param {Vocabulary} vocab
 */
async function runSide(rule, side, root, checksDir, series, vocab) {
  const dir = rule.fixtures && rule.fixtures[side];
  if (!dir) return [`rules.yaml has no fixtures.${side}`];
  const dirAbs = resolve(root, dir);
  if (!existsSync(dirAbs)) return [`directory not found: ${dir}`];
  let post, cfg;
  try { post = fixturePost(root, dir, rule, vocab); cfg = readFixtureConfig(dirAbs, vocab); } catch (e) { return [/** @type {Error} */ (e).message]; }
  if (rule.formats && !rule.formats.includes(post.format || vocab.defaultFormat)) return [`format "${post.format}" is not one the rule covers (${rule.formats.join(', ')})`];
  const art = artifactsFor(root, post, vocab);
  const kinds = presentKinds(art, rule.applies_to, vocab);
  if (kinds.length === 0) return [`holds none of the rule's kinds (${rule.applies_to.join(', ')}): it would test nothing`];
  if (side === 'fail' && !cfg.expect) return ['fixture.json needs "expect" (a substring of the finding this fixture must trigger)'];

  /** @type {Record<string, string | undefined>} */
  const before = {};
  for (const k of Object.keys(cfg.env || {})) before[k] = process.env[k];
  /** @type {import('./lib.mjs').Finding[]} */
  let findings;
  try {
    Object.assign(process.env, cfg.env || {});
    const mod = (await import(pathToFileURL(join(checksDir, `${rule.check}.mjs`)).href)).default;
    findings = await mod.run({ root, post, art, rule, series });
  } catch (e) {
    return [`check crashed: ${/** @type {Error} */ (e).message}`];
  } finally {
    for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }

  if (side === 'pass') return findings.map(f => `check fired: ${f.msg}`).slice(0, 3);
  const atLevel = findings.filter(f => (f.level || rule.level) === rule.level);
  if (atLevel.length === 0) return [findings.length ? `no finding at level ${rule.level} (got ${findings.map(f => f.level || rule.level).join(', ')})` : 'check found nothing'];
  if (!atLevel.some(f => f.msg.includes(/** @type {string} */ (cfg.expect)))) return [`no ${rule.level} finding contains "${cfg.expect}" (got: ${atLevel.map(f => f.msg).slice(0, 3).join(' | ')})`];
  return [];
}

/**
 * @param {Rule[]} rules @param {string} root @param {string} checksDir @param {any} series @param {Vocabulary} [vocab]
 * @returns {Promise<{problems: string[], covered: number, total: number}>}
 */
export async function checkFixtures(rules, root, checksDir, series, vocab = defaultVocabulary()) {
  /** @type {string[]} */
  const problems = [];
  let covered = 0;
  const checked = rules.filter(isCheckRule);
  for (const rule of checked) {
    if (!rule.fixtures) continue;
    covered++;
    for (const side of /** @type {const} */ (['pass', 'fail'])) {
      for (const p of await runSide(rule, side, root, checksDir, series, vocab)) problems.push(`${rule.id} ${side} fixture: ${p}`);
    }
  }
  return { problems, covered, total: checked.length };
}

async function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const rules = loadRules(root);
  const { problems, covered, total } = await checkFixtures(rules, root, join(root, 'tools/ci/checks'), loadSeries(root));
  const side = (/** @type {string} */ id, /** @type {string} */ s) => (problems.some(p => p.startsWith(`${id} ${s} fixture:`)) ? 'FAIL' : 'ok');
  const lines = rules.filter(r => isCheckRule(r) && r.fixtures).map(r => `${r.id} pass ${side(r.id, 'pass')} · fail ${side(r.id, 'fail')}`);
  lines.push(...problems.map(p => `  ${p}`));
  const total_line = `fixtures: ${covered} of ${total} script/render rules${problems.length ? ` — ${problems.length} problem(s)` : ' — all behave'}`;
  for (const l of [...lines.slice(0, 19), total_line]) console.log(l);
  process.exit(problems.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
