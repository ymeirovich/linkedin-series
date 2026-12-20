// @ts-check
// Purpose: one command for a post's video: narrate, cards, figures, check, render, record, in that order, each a child process.
//          It calls the existing tools; it copies none of their code. HyperFrames is pinned in config/video.json.
// Usage:   node tools/video/run.mjs --post <slug> [--from <step>] [--only <step>] [--dry-run] [--force]     (npm run video -- ...)
//          steps: narrate, cards, figures, check (hyperframes posts only), render, record
// Output:  <animation dir>/video-run.json (pin, renderer, per step: argv, exit, seconds, input hash, skipped) and one line:
//          VIDEO PASS <slug> <s>s  |  VIDEO FAIL <slug> at <step>: <reason>
//          Exit 0 pass, 1 a step failed (it exited 1), 2 error (a step exited 2 or did not run, or the post or folder is missing).
//          Every child runs with HYPERFRAMES_NO_WARM_CHECK=1 (no detached background check). A child killed by a signal within 5 s of starting is run once more;
//          video-run.json then has retried: true and firstSignal. A normal non-zero exit is never retried.
//          A step whose input hash matches its last passing run is skipped (--force reruns). --dry-run prints each argv and writes nothing.
// Seams:   the process runner is a function argument, so tests stub every command; exit 0/1/2; one summary line; node built-ins and tools/ci/lib.mjs only.
// Gate:    a hyperframes post renders only when `hyperframes check --json --at-transitions --budget 8m` passed on the composition as it is now
//          (exit 0 and ok:true in <dir>/hyperframes-check.json, same input hash as the render); else VIDEO FAIL at render, exit 1. custom posts have no check.
// Renderers: "hyperframes" = npx -y hyperframes@<pin> render; "custom" = the post's render.mjs (JPEG frames/), then one ffmpeg encode with narration.wav.
//          config/video.json names which post uses which. Figures: `node build.mjs` in each <dir>/figures/*/ (its *.html output is not an input).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compositionHash, loadPosts, sha256File } from '../ci/lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const STEPS = ['narrate', 'cards', 'figures', 'check', 'render', 'record'];
const RECORD = 'video-run.json';
/** Outputs and tool state: never an input of the composition hash. */
const CHECK = 'hyperframes-check.json';
const OUTPUT_DIRS = new Set(['renders', 'frames', 'node_modules', '.git', '.hyperframes']);
const OUTPUT_FILES = new Set([RECORD, CHECK, 'render-record.json']);

/** @typedef {{status: number|null, error?: string, signal?: string, elapsedMs?: number}} ProcResult  signal: what ended the child; elapsedMs: how long it ran */
/** @typedef {(argv: string[], opts: {cwd: string, stdout?: string, env?: Record<string, string>}) => ProcResult} ProcRunner  stdout: a file the child's stdout is written to (stderr still passes through) */
/** @typedef {{step: string, name: string, argv: string[], cwd: string, hash: () => string, out?: string, stdout?: string}} Plan  hash is read when the step starts, so it sees what earlier steps wrote; out must exist for a skip */
/** @typedef {{step: string, name: string, argv: string[], exit: number, seconds: number, hash: string, skipped: boolean, retried?: boolean, firstSignal?: string}} StepRecord */

/** A problem with the request (no post, no folder, bad flag); the shell turns it into exit 2. */
export class VideoError extends Error {}

/** The default runner: the child's output goes straight through. @type {ProcRunner} */
export const spawnRunner = (argv, { cwd, stdout, env }) => {
  const fd = stdout ? openSync(stdout, 'w') : null;
  const t0 = Date.now();
  const r = spawnSync(argv[0], argv.slice(1), { cwd, env: { ...process.env, ...env }, stdio: ['inherit', fd ?? 'inherit', 'inherit'] });
  if (fd !== null) closeSync(fd);
  return { status: r.status, signal: r.signal || undefined, elapsedMs: Date.now() - t0, error: r.error ? r.error.message : r.signal ? `signal ${r.signal}` : undefined };
};

/** Every child's extra environment: HyperFrames must not leave a detached warm check (and its Chrome) behind. */
const CHILD_ENV = { HYPERFRAMES_NO_WARM_CHECK: '1' };
/** A child ended by a signal within this long of starting was killed at launch, not by its own work. */
const LAUNCH_KILL_MS = 5000;

/** @param {string} root @returns {{hyperframesVersion: string, fps: number, defaultRenderer: string, renderers: Record<string, string>}} */
export function loadVideoConfig(root) {
  const c = JSON.parse(readFileSync(join(root, 'config/video.json'), 'utf8'));
  if (typeof c.hyperframesVersion !== 'string' || !c.hyperframesVersion) throw new VideoError('config/video.json has no hyperframesVersion');
  if (!(c.fps > 0)) throw new VideoError('config/video.json has no fps');
  return { renderers: {}, defaultRenderer: 'hyperframes', ...c };
}

/** Every file under `dir` (sorted, relative), minus outputs. @param {string} dir @param {(rel: string) => boolean} [skip] @returns {string[]} */
function filesUnder(dir, skip = () => false) {
  /** @type {string[]} */ const out = [];
  /** @param {string} d */
  const walk = d => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = join(d, e.name); const rel = relative(dir, p);
      if (skip(rel)) continue;
      if (e.isDirectory()) { if (!OUTPUT_DIRS.has(e.name)) walk(p); } else if (e.isFile() && !OUTPUT_FILES.has(e.name)) out.push(p);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/** Hash of named files and extra strings: path, bytes, and the labels. A missing file hashes as "missing", so adding it changes the hash.
 *  @param {string[]} files absolute paths @param {string[]} [labels] @param {string} [base] paths are hashed relative to this */
function hashOf(files, labels = [], base = '') {
  const h = createHash('sha256');
  for (const l of labels) h.update(`${l}\0`);
  for (const f of files) {
    h.update(`${base ? relative(base, f) : f}\0`);
    h.update(existsSync(f) ? readFileSync(f) : 'missing');
    h.update('\0');
  }
  return h.digest('hex');
}

/** Resolve a post's animation folder from the post lists (private/posts.json wins over config/posts.json). @param {string} root @param {string} slug */
function resolvePost(root, slug) {
  const post = loadPosts(root).find(p => p.slug === slug);
  if (!post) throw new VideoError(`no post "${slug}" in private/posts.json or config/posts.json`);
  if (!post.animation) throw new VideoError(`post "${slug}" has no animation folder`);
  const dir = join(root, post.animation);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new VideoError(`animation folder not found: ${post.animation}`);
  return { post, dir };
}

/** The planned child processes for a post, in order, with each step's input hash.
 *  @param {string} root @param {string} slug @returns {{dir: string, renderer: string, pin: string, fps: number, mp4: string, plan: Plan[]}} */
export function planSteps(root, slug) {
  const cfg = loadVideoConfig(root);
  const { dir } = resolvePost(root, slug);
  const renderer = cfg.renderers[slug] || cfg.defaultRenderer;
  if (renderer !== 'hyperframes' && renderer !== 'custom') throw new VideoError(`unknown renderer "${renderer}" for ${slug}`);
  const pin = cfg.hyperframesVersion; const fps = cfg.fps;
  const mp4 = join(dir, 'renders', `${slug}.mp4`);
  /** @type {Plan[]} */ const plan = [];
  const add = (/** @type {string} */ step, /** @type {string} */ name, /** @type {string[]} */ argv, /** @type {string} */ cwd, /** @type {() => string} */ hash, /** @type {string} */ out = '') =>
    plan.push({ step, name, argv, cwd, hash, out: out || undefined });
  const pinLabel = `hyperframes@${pin}`;

  add('narrate', 'narrate', ['npm', 'run', 'narrate', '--', dir], root,
    () => hashOf([join(dir, 'narration', 'sentences.json'), join(root, 'config/narration.json')], [pinLabel], root), join(dir, 'narration.wav'));
  add('cards', 'cards', ['node', 'tools/cards.mjs', '--post', slug], root,
    () => hashOf([join(root, 'animation/shared/series-cards.js'), join(root, 'config/series.json')], [], root), join(dir, 'shared', 'series.js'));
  const figRoot = join(dir, 'figures');
  if (existsSync(figRoot)) {
    for (const f of readdirSync(figRoot, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort()) {
      const fd = join(figRoot, f);
      if (!existsSync(join(fd, 'build.mjs'))) continue;
      add('figures', `figures/${f}`, ['node', 'build.mjs'], fd, () => hashOf(filesUnder(fd, rel => rel.endsWith('.html')), [], fd));
    }
  }
  const renderHash = () => hashOf(filesUnder(dir), [renderer, String(fps), pinLabel], dir);
  if (renderer === 'hyperframes') {
    add('check', 'check', ['npx', '-y', pinLabel, 'check', dir, '--json', '--at-transitions', '--budget', '8m'], root, renderHash, join(dir, CHECK));
    plan[plan.length - 1].stdout = join(dir, CHECK);
    add('render', 'render', ['npx', '-y', pinLabel, 'render', dir, '-o', mp4, '--fps', String(fps)], root, renderHash, mp4);
  } else {
    add('render', 'render/frames', ['node', 'render.mjs'], dir, renderHash, join(dir, 'frames', 'f00000.jpg'));
    add('render', 'render/encode', ['ffmpeg', '-y', '-framerate', String(fps), '-i', join(dir, 'frames', 'f%05d.jpg'), '-i', join(dir, 'narration.wav'),
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', mp4], dir, renderHash, mp4);
  }
  add('record', 'record', ['node', 'tools/ci/render-record.mjs', '--post', slug, '--video', mp4], root,
    () => createHash('sha256').update(`${existsSync(mp4) ? sha256File(mp4) : 'no-video'}\0${compositionHash(dir)}`).digest('hex'), join(dir, 'render-record.json'));
  return { dir, renderer, pin, fps, mp4, plan };
}

/** Does hyperframes-check.json show a pass: the JSON parses and says ok: true. null when it is missing or unreadable. @param {string} file @returns {boolean|null} */
export function readCheckPass(file) {
  try { const j = JSON.parse(readFileSync(file, 'utf8')); return j && typeof j === 'object' ? j.ok === true : null; } catch { return null; }
}

/** @param {string} dir @returns {{steps: StepRecord[]}|null} */
function readRecord(dir) {
  try { const r = JSON.parse(readFileSync(join(dir, RECORD), 'utf8')); return Array.isArray(r.steps) ? r : null; } catch { return null; }
}

/** Run the video steps for one post.
 *  @param {string[]} argv the command line after the script name
 *  @param {{root?: string, run?: ProcRunner, now?: () => number, log?: (line: string) => void}} [io] injected for tests
 *  @returns {{code: number, line: string}} */
export function runVideo(argv, io = {}) {
  const root = io.root || ROOT; const run = io.run || spawnRunner; const now = io.now || (() => Date.now()); const log = io.log || (() => {});
  const t0 = now();
  let slug = '?';
  try {
    const val = (/** @type {string} */ f) => { const i = argv.indexOf(f); if (i === -1) return null; const v = argv[i + 1]; if (!v || v.startsWith('--')) throw new VideoError(`${f} needs a value`); return v; };
    const known = new Set(['--post', '--from', '--only', '--dry-run', '--force']);
    const values = new Set(['--post', '--from', '--only']);
    for (let i = 0; i < argv.length; i++) {
      if (!known.has(argv[i])) throw new VideoError(`unknown argument ${argv[i]}; usage: --post <slug> [--from <step>] [--only <step>] [--dry-run] [--force]`);
      if (values.has(argv[i])) i++;
    }
    const post = val('--post'); const from = val('--from'); const only = val('--only');
    if (!post) throw new VideoError('usage: --post <slug> [--from <step>] [--only <step>] [--dry-run] [--force]');
    slug = post;
    for (const s of [from, only]) if (s && !STEPS.includes(s)) throw new VideoError(`unknown step "${s}"; steps: ${STEPS.join(', ')}`);
    const dry = argv.includes('--dry-run'); const force = argv.includes('--force');

    const { dir, renderer, pin, fps, plan } = planSteps(root, slug);
    const prior = readRecord(dir);
    const selected = plan.filter(p => (only ? p.step === only : from ? STEPS.indexOf(p.step) >= STEPS.indexOf(from) : true));
    // A render needs its composition: index.html for hyperframes, render.mjs for custom. Checked at setup, before any step runs.
    if (selected.some(p => p.step === 'render' || p.step === 'check')) {
      const need = renderer === 'hyperframes' ? 'index.html' : 'render.mjs';
      if (!existsSync(join(dir, need))) throw new VideoError(`no composition: ${relative(root, join(dir, need))} not found (${renderer} post)`);
    }
    const lastPass = (/** @type {Plan} */ p, /** @type {string} */ hash) =>
      prior?.steps.find(r => r.name === p.name && r.exit === 0 && r.hash === hash && (!p.out || existsSync(p.out)));

    if (dry) {
      for (const p of selected) log(`${p.name}: ${p.argv.join(' ')}${!force && lastPass(p, p.hash()) ? '   [unchanged: would skip]' : ''}${p.cwd === root ? '' : `   (in ${relative(root, p.cwd) || '.'})`}`);
      return { code: 0, line: `VIDEO PASS ${slug} 0.0s (dry run: ${selected.length} steps, ${renderer}, hyperframes@${pin})` };
    }

    /** Records by step name: those of this run replace the prior ones; steps not selected keep theirs. @type {Map<string, StepRecord>} */
    const records = new Map((prior?.steps || []).filter(r => plan.some(p => p.name === r.name)).map(r => [r.name, r]));
    const save = () => {
      const steps = plan.map(p => records.get(p.name)).filter(/** @returns {r is StepRecord} */ r => !!r);
      writeFileSync(join(dir, RECORD), `${JSON.stringify({ slug, pin, renderer, fps, steps }, null, 2)}\n`);
    };
    mkdirSync(join(dir, 'renders'), { recursive: true });
    for (const p of selected) {
      const hash = p.hash();
      if (p.step === 'render' && renderer === 'hyperframes') { // the gate: only a passing check on this exact composition lets a render run
        const c = records.get('check');
        if (!(c && c.exit === 0 && c.hash === hash && readCheckPass(join(dir, CHECK)) === true)) return { code: 1, line: `VIDEO FAIL ${slug} at render: no passing check for this composition` };
      }
      if (!force && lastPass(p, hash)) { records.set(p.name, { step: p.step, name: p.name, argv: p.argv, exit: 0, seconds: 0, hash, skipped: true }); continue; }
      const s0 = now();
      const opts = p.stdout ? { cwd: p.cwd, stdout: p.stdout, env: CHILD_ENV } : { cwd: p.cwd, env: CHILD_ENV };
      let r = run(p.argv, opts);
      /** @type {string|undefined} */ let firstSignal;
      if (r.signal && (r.elapsedMs ?? Infinity) < LAUNCH_KILL_MS) { firstSignal = r.signal; r = run(p.argv, opts); } // a launch kill: one more try, recorded
      const seconds = Math.round((now() - s0)) / 1000;
      let exit = r.status === null ? 2 : r.status;
      let verdict = '';
      if (p.step === 'check' && exit === 0) { // exit 0 alone is not a pass: the JSON must say so too, and a missing one is an error
        const ok = readCheckPass(join(dir, CHECK));
        if (ok !== true) { exit = ok === null ? 2 : 1; verdict = ok === null ? `${CHECK} missing or not JSON` : `${CHECK} says ok: false`; }
      }
      records.set(p.name, { step: p.step, name: p.name, argv: p.argv, exit, seconds, hash, skipped: false, ...(firstSignal ? { retried: true, firstSignal } : {}) });
      save();
      if (exit !== 0) {
        const why = r.error ? r.error : verdict || `exited ${exit}`;
        return { code: exit === 1 ? 1 : 2, line: `VIDEO FAIL ${slug} at ${p.step}: ${why}${exit === 1 || exit === 2 ? '' : ' (not a 0/1/2 exit)'}` };
      }
    }
    save();
    return { code: 0, line: `VIDEO PASS ${slug} ${((now() - t0) / 1000).toFixed(1)}s` };
  } catch (e) {
    return { code: 2, line: `VIDEO FAIL ${slug} at setup: ${/** @type {Error} */ (e).message}` };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = runVideo(process.argv.slice(2), { log: l => console.log(l) });
  console.log(r.line);
  process.exit(r.code);
}
