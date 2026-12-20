// @ts-check
// Purpose: tests for the one-command video runner with every child process stubbed: order and argv for both renderers, the pin, exit codes,
//          skip and --force, --from/--only, --dry-run writes nothing, the shape of video-run.json, the hyperframes check step and the render gate.
// Usage: node --test tools/ci/test/video-run.test.mjs
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runVideo, STEPS } from '../../video/run.mjs';

const PIN = '9.8.7';

/** A repo root with two posts: `hf` (default renderer, one figure) and `cu` (custom renderer, no figures). @returns {string} */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'video-run-'));
  const w = (/** @type {string} */ rel, /** @type {string} */ body) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), body); };
  w('config/video.json', JSON.stringify({ hyperframesVersion: PIN, fps: 24, defaultRenderer: 'hyperframes', renderers: { cu: 'custom' } }));
  w('config/posts.json', JSON.stringify({ posts: [{ slug: 'hf', animation: 'animation/hf' }, { slug: 'cu', animation: 'animation/cu' }, { slug: 'gone', animation: 'animation/gone' }, { slug: 'bare' }] }));
  w('config/narration.json', '{}'); w('config/series.json', '{}'); w('animation/shared/series-cards.js', '// cards');
  for (const s of ['hf', 'cu']) { w(`animation/${s}/index.html`, '<html></html>'); w(`animation/${s}/narration/sentences.json`, '{"sentences":[]}'); }
  w('animation/cu/render.mjs', '// render');
  w('animation/hf/figures/dial/build.mjs', '// build'); w('animation/hf/figures/dial/model.mjs', '// model');
  return root;
}

/** A stub runner: records every call (with the env it was given); `results` maps a joined-argv fragment to a queue of full results (signal, elapsedMs), the last one repeating; `exits` maps a joined-argv fragment to an exit code; `touch` is called per command (to create outputs).
 *  A command given a `stdout` file gets the check's JSON written there: `{"ok":true}` unless `checkJson` says otherwise.
 *  @param {{results?: Record<string, any[]>, exits?: Record<string, number|null>, touch?: (argv: string[]) => void, checkJson?: string|null}} [o] */
function stub(o = {}) {
  /** @type {{argv: string[], cwd: string, env?: Record<string, string>}[]} */ const calls = [];
  const run = (/** @type {string[]} */ argv, /** @type {{cwd: string, stdout?: string, env?: Record<string, string>}} */ { cwd, stdout, env }) => {
    calls.push({ argv, cwd, env }); o.touch?.(argv);
    if (stdout && o.checkJson !== null) writeFileSync(stdout, o.checkJson ?? '{"ok":true}');
    const key = Object.keys(o.exits || {}).find(k => argv.join(' ').includes(k));
    const seq = Object.keys(o.results || {}).find(k => argv.join(' ').includes(k));
    if (seq) { const q = /** @type {any[]} */ (o.results?.[seq]); return q.length > 1 ? q.shift() : q[0]; }
    return { status: key ? /** @type {number|null} */ (o.exits?.[key]) : 0 };
  };
  return { calls, run };
}
/** Writes what each real tool would write (narration.wav, shared/series.js, the frames, the video, render-record.json), so skips have outputs to find.
 *  @param {string} root @param {string} slug */
const writeVideo = (root, slug) => (/** @type {string[]} */ argv) => {
  const d = join(root, `animation/${slug}`);
  const w = (/** @type {string} */ rel) => { mkdirSync(dirname(join(d, rel)), { recursive: true }); writeFileSync(join(d, rel), 'out'); };
  if (argv[0] === 'npm') w('narration.wav');
  if (argv[1] === 'tools/cards.mjs') w('shared/series.js');
  if (argv[0] === 'npx' || argv[0] === 'ffmpeg') w(`renders/${slug}.mp4`);
  if (argv[1] === 'render.mjs') w('frames/f00000.jpg');
  if (argv[1] === 'tools/ci/render-record.mjs') w('render-record.json');
};
let clock = 0; const now = () => (clock += 500);

test('a hyperframes post runs narrate, cards, figures, check, render, record in order, with the pin in the npx argv', () => {
  const root = fixture(); const s = stub({ touch: writeVideo(root, 'hf') });
  const r = runVideo(['--post', 'hf'], { root, run: s.run, now });
  assert.equal(r.code, 0); assert.match(r.line, /^VIDEO PASS hf \d+\.\ds$/);
  const dir = join(root, 'animation/hf');
  assert.deepEqual(s.calls.map(c => c.argv), [
    ['npm', 'run', 'narrate', '--', dir],
    ['node', 'tools/cards.mjs', '--post', 'hf'],
    ['node', 'build.mjs'],
    ['npx', '-y', `hyperframes@${PIN}`, 'check', dir, '--json', '--at-transitions', '--budget', '8m'],
    ['npx', '-y', `hyperframes@${PIN}`, 'render', dir, '-o', join(dir, 'renders/hf.mp4'), '--fps', '24'],
    ['node', 'tools/ci/render-record.mjs', '--post', 'hf', '--video', join(dir, 'renders/hf.mp4')],
  ]);
  assert.equal(s.calls[2].cwd, join(dir, 'figures/dial'));
  assert.equal(readFileSync(join(dir, 'hyperframes-check.json'), 'utf8'), '{"ok":true}'); // the check's stdout landed in the post folder
  for (const c of s.calls.filter(c => c.argv[0] === 'npx')) assert.equal(c.argv[2], `hyperframes@${PIN}`);
});

test('a custom post renders through its own render.mjs, then one ffmpeg encode with its narration into the same output path', () => {
  const root = fixture(); const s = stub({ touch: writeVideo(root, 'cu') });
  assert.equal(runVideo(['--post', 'cu'], { root, run: s.run, now }).code, 0);
  const dir = join(root, 'animation/cu'); const mp4 = join(dir, 'renders/cu.mp4');
  assert.deepEqual(s.calls.map(c => c.argv.slice(0, 2).join(' ')), ['npm run', 'node tools/cards.mjs', 'node render.mjs', 'ffmpeg -y', 'node tools/ci/render-record.mjs']);
  assert.equal(s.calls[2].cwd, dir);
  const enc = s.calls[3].argv;
  assert.deepEqual(enc.slice(0, 7), ['ffmpeg', '-y', '-framerate', '24', '-i', join(dir, 'frames/f%05d.jpg'), '-i']);
  assert.equal(enc[7], join(dir, 'narration.wav')); assert.equal(enc.at(-1), mp4);
  assert.equal(s.calls.some(c => c.argv[0] === 'npx' || c.argv.includes('check')), false, 'no check step, no npx for a custom post');
  assert.equal(existsSync(join(dir, 'hyperframes-check.json')), false);
  assert.equal(s.calls.at(-1)?.argv.at(-1), mp4);
});

test('the first failing step stops the run: a step that exits 1 gives exit 1, one that exits 2 or never ran gives exit 2', () => {
  const root = fixture();
  let s = stub({ exits: { 'tools/cards.mjs': 1 } });
  let r = runVideo(['--post', 'hf'], { root, run: s.run, now });
  assert.equal(r.code, 1); assert.equal(r.line, 'VIDEO FAIL hf at cards: exited 1'); assert.equal(s.calls.length, 2);
  s = stub({ exits: { 'npm run narrate': 2 } });
  r = runVideo(['--post', 'hf'], { root, run: s.run, now });
  assert.equal(r.code, 2); assert.match(r.line, /^VIDEO FAIL hf at narrate: exited 2/); assert.equal(s.calls.length, 1);
  s = stub({ exits: { 'build.mjs': null } });
  r = runVideo(['--post', 'hf'], { root, run: s.run, now });
  assert.equal(r.code, 2); assert.match(r.line, /at figures/);
  const rec = JSON.parse(readFileSync(join(root, 'animation/hf/video-run.json'), 'utf8'));
  assert.deepEqual(rec.steps.map((/** @type {any} */ x) => [x.name, x.exit]), [['narrate', 0], ['cards', 0], ['figures/dial', 2]]);
});

test('a missing post, a post without an animation, a missing folder, a bad flag or a bad step is exit 2, never a pass', () => {
  const root = fixture(); const s = stub();
  for (const argv of [['--post', 'nope'], ['--post', 'bare'], ['--post', 'gone'], [], ['--post', 'hf', '--bogus'], ['--post', 'hf', '--only', 'dance']]) {
    const r = runVideo(argv, { root, run: s.run, now });
    assert.equal(r.code, 2, argv.join(' ')); assert.match(r.line, /^VIDEO FAIL /);
  }
  assert.equal(s.calls.length, 0);
});

test('an unchanged step is skipped on the next run, a changed input reruns it and what reads its output, and --force reruns all', () => {
  const root = fixture(); const touch = writeVideo(root, 'hf');
  const mk = () => stub({ touch });
  const first = mk(); runVideo(['--post', 'hf'], { root, run: first.run, now });
  assert.equal(first.calls.length, 6);
  const again = mk(); const r = runVideo(['--post', 'hf'], { root, run: again.run, now });
  assert.equal(r.code, 0); assert.equal(again.calls.length, 0);
  const rec = JSON.parse(readFileSync(join(root, 'animation/hf/video-run.json'), 'utf8'));
  assert.equal(rec.steps.length, 6); assert.ok(rec.steps.every((/** @type {any} */ x) => x.skipped === true && x.exit === 0));
  // a figure's source changes: its step reruns, then the render (which reads the built figure); narrate and cards do not
  writeFileSync(join(root, 'animation/hf/figures/dial/model.mjs'), '// model v2');
  const changed = mk(); runVideo(['--post', 'hf'], { root, run: changed.run, now });
  assert.deepEqual(changed.calls.map(c => (c.argv[0] === 'npx' ? c.argv[3] : c.argv[1])), ['build.mjs', 'check', 'render', 'tools/ci/render-record.mjs']); // the figure source is part of the composition, so record reruns too
  // --force reruns every step
  const forced = mk(); runVideo(['--post', 'hf', '--force'], { root, run: forced.run, now });
  assert.equal(forced.calls.length, 6);
  // a step whose output is gone is not skipped even when its hash matches
  rmSync(join(root, 'animation/hf/renders/hf.mp4'));
  const lost = mk(); runVideo(['--post', 'hf'], { root, run: lost.run, now });
  assert.ok(lost.calls.some(c => c.argv[3] === 'render'));
});

test('a failed step is not skipped next time, and a changed pin reaches the render argv and reruns it', () => {
  const root = fixture(); const touch = writeVideo(root, 'hf');
  runVideo(['--post', 'hf'], { root, run: stub({ touch, exits: { 'tools/cards.mjs': 1 } }).run, now });
  const retry = stub({ touch }); runVideo(['--post', 'hf'], { root, run: retry.run, now });
  assert.deepEqual(retry.calls.map(c => c.argv[1]).slice(0, 1), ['tools/cards.mjs']); // narrate passed and is skipped; cards reruns
  writeFileSync(join(root, 'config/video.json'), JSON.stringify({ hyperframesVersion: '9.8.8', fps: 24, defaultRenderer: 'hyperframes', renderers: {} }));
  const bumped = stub({ touch }); runVideo(['--post', 'hf'], { root, run: bumped.run, now });
  assert.ok(bumped.calls.filter(c => c.argv[0] === 'npx').length === 2 && bumped.calls.every(c => c.argv[0] !== 'npx' || c.argv[2] === 'hyperframes@9.8.8'));
  assert.ok(bumped.calls.some(c => c.argv[0] === 'npm'), 'narrate also reruns: the pin is one of its inputs');
});

test('--only runs one step and --from runs that step and the ones after it', () => {
  const root = fixture(); const touch = writeVideo(root, 'hf');
  const names = (/** @type {{argv: string[]}[]} */ calls) => calls.map(c => c.argv[0] === 'npx' ? c.argv[3] : c.argv[0] === 'npm' ? 'narrate' : c.argv[1] === 'build.mjs' ? 'figures' : c.argv[1].includes('cards') ? 'cards' : 'record');
  let s = stub({ touch }); runVideo(['--post', 'hf', '--only', 'cards'], { root, run: s.run, now });
  assert.deepEqual(names(s.calls), ['cards']);
  s = stub({ touch }); runVideo(['--post', 'hf', '--only', 'figures'], { root, run: s.run, now });
  assert.deepEqual(names(s.calls), ['figures']);
  s = stub({ touch }); runVideo(['--post', 'hf', '--from', 'figures', '--force'], { root, run: s.run, now });
  assert.deepEqual(names(s.calls), ['figures', 'check', 'render', 'record']);
  assert.deepEqual(STEPS, ['narrate', 'cards', 'figures', 'check', 'render', 'record']);
  // the record keeps the steps that were not selected
  const rec = JSON.parse(readFileSync(join(root, 'animation/hf/video-run.json'), 'utf8'));
  assert.deepEqual(rec.steps.map((/** @type {any} */ x) => x.step), ['cards', 'figures', 'check', 'render', 'record']);
});

test('--dry-run prints each step argv and writes nothing, not even renders/', () => {
  const root = fixture(); const s = stub(); /** @type {string[]} */ const out = [];
  const r = runVideo(['--post', 'hf', '--dry-run'], { root, run: s.run, now, log: l => out.push(l) });
  assert.equal(r.code, 0); assert.match(r.line, /dry run/); assert.equal(s.calls.length, 0);
  assert.equal(out.length, 6); assert.match(out[3], new RegExp(`^check: npx -y hyperframes@${PIN} check .* --json --at-transitions --budget 8m`)); assert.match(out[4], new RegExp(`^render: npx -y hyperframes@${PIN} render `));
  assert.equal(existsSync(join(root, 'animation/hf/video-run.json')), false);
  assert.equal(existsSync(join(root, 'animation/hf/renders')), false);
});

test('video-run.json holds the pin, the renderer and, per step, argv, exit, seconds, input hash and skipped', () => {
  const root = fixture(); const s = stub({ touch: writeVideo(root, 'cu') });
  runVideo(['--post', 'cu'], { root, run: s.run, now });
  const rec = JSON.parse(readFileSync(join(root, 'animation/cu/video-run.json'), 'utf8'));
  assert.equal(rec.slug, 'cu'); assert.equal(rec.pin, PIN); assert.equal(rec.renderer, 'custom'); assert.equal(rec.fps, 24);
  assert.deepEqual(rec.steps.map((/** @type {any} */ x) => x.name), ['narrate', 'cards', 'render/frames', 'render/encode', 'record']);
  for (const x of rec.steps) {
    assert.deepEqual(Object.keys(x).sort(), ['argv', 'exit', 'hash', 'name', 'seconds', 'skipped', 'step']);
    assert.ok(Array.isArray(x.argv) && x.argv.length); assert.equal(x.exit, 0); assert.equal(x.skipped, false);
    assert.equal(typeof x.seconds, 'number'); assert.match(x.hash, /^[0-9a-f]{64}$|^no-video$/);
  }
});

/** @param {string} root @param {string} slug */
const stepNames = (root, slug) => JSON.parse(readFileSync(join(root, `animation/${slug}/video-run.json`), 'utf8')).steps.map((/** @type {any} */ x) => `${x.name}:${x.exit}`);

test('the gate: --only render and --from render are refused with exit 1 when there is no passing check, and nothing renders', () => {
  const root = fixture();
  for (const argv of [['--post', 'hf', '--only', 'render'], ['--post', 'hf', '--from', 'render']]) {
    const s = stub({ touch: writeVideo(root, 'hf') });
    const r = runVideo(argv, { root, run: s.run, now });
    assert.equal(r.code, 1, argv.join(' ')); assert.equal(r.line, 'VIDEO FAIL hf at render: no passing check for this composition');
    assert.equal(s.calls.length, 0);
  }
  assert.equal(existsSync(join(root, 'animation/hf/renders/hf.mp4')), false);
});

test('the gate: a render is refused when the composition changed after the check, and runs again once the check is rerun', () => {
  const root = fixture(); const touch = writeVideo(root, 'hf');
  assert.equal(runVideo(['--post', 'hf', '--only', 'check'], { root, run: stub({ touch }).run, now }).code, 0);
  const ok = stub({ touch }); // composition untouched since the check: --only render passes the gate
  assert.equal(runVideo(['--post', 'hf', '--only', 'render'], { root, run: ok.run, now }).code, 0); assert.equal(ok.calls.length, 1);
  writeFileSync(join(root, 'animation/hf/index.html'), '<html>changed</html>');
  const s = stub({ touch }); const r = runVideo(['--post', 'hf', '--only', 'render', '--force'], { root, run: s.run, now });
  assert.equal(r.code, 1); assert.match(r.line, /at render: no passing check for this composition/); assert.equal(s.calls.length, 0);
  const again = stub({ touch }); assert.equal(runVideo(['--post', 'hf', '--from', 'check'], { root, run: again.run, now }).code, 0);
  assert.deepEqual(again.calls.map(c => c.argv[0] === 'npx' ? c.argv[3] : c.argv[1]), ['check', 'render', 'tools/ci/render-record.mjs']);
});

test('the gate: a check that exits 1 stops the run before render, and the writing of video-run.json or the check output does not stale the check', () => {
  const root = fixture(); const touch = writeVideo(root, 'hf');
  const s = stub({ touch, exits: { ' check ': 1 }, checkJson: '{"ok":false}' });
  const r = runVideo(['--post', 'hf'], { root, run: s.run, now });
  assert.equal(r.code, 1); assert.equal(r.line, 'VIDEO FAIL hf at check: exited 1');
  assert.equal(s.calls.some(c => c.argv[3] === 'render'), false);
  assert.deepEqual(stepNames(root, 'hf').slice(-1), ['check:1']);
  // a passing check, then the runner's own outputs (video-run.json, hyperframes-check.json, .hyperframes/) are all in place: the render still passes the gate
  const p = stub({ touch }); mkdirSync(join(root, 'animation/hf/.hyperframes'), { recursive: true });
  runVideo(['--post', 'hf', '--only', 'check'], { root, run: p.run, now });
  writeFileSync(join(root, 'animation/hf/.hyperframes/report.json'), '{"x":1}');
  assert.equal(runVideo(['--post', 'hf', '--only', 'render'], { root, run: stub({ touch }).run, now }).code, 0);
});

test('a check that exits 0 but whose JSON says ok:false is exit 1, and one with no readable JSON is exit 2: never a pass', () => {
  const root = fixture(); const touch = writeVideo(root, 'hf');
  let s = stub({ touch, checkJson: '{"ok":false}' });
  let r = runVideo(['--post', 'hf', '--only', 'check'], { root, run: s.run, now });
  assert.equal(r.code, 1); assert.match(r.line, /at check: .*ok: false/);
  s = stub({ touch, checkJson: 'not json' });
  r = runVideo(['--post', 'hf', '--only', 'check', '--force'], { root, run: s.run, now });
  assert.equal(r.code, 2); assert.match(r.line, /at check: .*missing or not JSON/);
  r = runVideo(['--post', 'hf', '--only', 'render'], { root, run: stub({ touch }).run, now });
  assert.equal(r.code, 1, 'a failed check never opens the gate');
});

test('a render with no composition is exit 2 at setup, before any step runs: index.html for hyperframes, render.mjs for custom', () => {
  const root = fixture(); const s = stub();
  rmSync(join(root, 'animation/hf/index.html')); rmSync(join(root, 'animation/cu/render.mjs'));
  let r = runVideo(['--post', 'hf'], { root, run: s.run, now });
  assert.equal(r.code, 2); assert.match(r.line, /^VIDEO FAIL hf at setup: no composition: animation\/hf\/index\.html not found/);
  r = runVideo(['--post', 'hf', '--only', 'render'], { root, run: s.run, now }); assert.equal(r.code, 2);
  r = runVideo(['--post', 'cu'], { root, run: s.run, now });
  assert.equal(r.code, 2); assert.match(r.line, /^VIDEO FAIL cu at setup: no composition: animation\/cu\/render\.mjs not found/);
  r = runVideo(['--post', 'hf', '--dry-run'], { root, run: s.run, now }); assert.equal(r.code, 2);
  assert.equal(s.calls.length, 0); assert.equal(existsSync(join(root, 'animation/hf/video-run.json')), false);
  // a step before render that needs no composition is not blocked
  r = runVideo(['--post', 'hf', '--only', 'cards'], { root, run: stub({ touch: writeVideo(root, 'hf') }).run, now }); assert.equal(r.code, 0);
  writeFileSync(join(root, 'animation/cu/render.mjs'), '// render');
  assert.equal(runVideo(['--post', 'cu', '--dry-run'], { root, run: s.run, now }).code, 0);
});

test('record re-runs when only the composition changed, even though the mp4 bytes are identical', () => {
  const root = fixture(); const touch = writeVideo(root, 'hf');
  runVideo(['--post', 'hf'], { root, run: stub({ touch }).run, now });
  assert.equal(runVideo(['--post', 'hf'], { root, run: stub({ touch }).run, now }).code, 0); // nothing changed: nothing runs
  writeFileSync(join(root, 'animation/hf/index.html'), '<html>v2</html>');
  const s = stub({ touch }); // the stub writes the same 'out' bytes to the mp4 each time
  runVideo(['--post', 'hf', '--only', 'record'], { root, run: s.run, now });
  assert.deepEqual(s.calls.map(c => c.argv[1]), ['tools/ci/render-record.mjs']);
  const again = stub({ touch }); runVideo(['--post', 'hf', '--only', 'record'], { root, run: again.run, now });
  assert.equal(again.calls.length, 0, 'unchanged composition and video: skipped');
});

test('every child runs with HYPERFRAMES_NO_WARM_CHECK=1', () => {
  const root = fixture(); const s = stub({ touch: writeVideo(root, 'hf') });
  runVideo(['--post', 'hf'], { root, run: s.run, now });
  assert.equal(s.calls.length, 6);
  for (const c of s.calls) assert.equal(c.env?.HYPERFRAMES_NO_WARM_CHECK, '1', c.argv.join(' '));
});

test('a launch kill (signal within 5 s) is run once more and recorded; a second kill is exit 2', () => {
  const root = fixture(); const touch = writeVideo(root, 'hf');
  let s = stub({ touch, results: { 'tools/cards.mjs': [{ status: null, signal: 'SIGKILL', elapsedMs: 400 }, { status: 0 }] } });
  let r = runVideo(['--post', 'hf', '--only', 'cards'], { root, run: s.run, now });
  assert.equal(r.code, 0); assert.equal(s.calls.length, 2);
  const rec = JSON.parse(readFileSync(join(root, 'animation/hf/video-run.json'), 'utf8'));
  assert.equal(rec.steps[0].retried, true); assert.equal(rec.steps[0].firstSignal, 'SIGKILL'); assert.equal(rec.steps[0].exit, 0);
  s = stub({ touch, results: { 'tools/cards.mjs': [{ status: null, signal: 'SIGKILL', elapsedMs: 400 }] } });
  r = runVideo(['--post', 'hf', '--only', 'cards', '--force'], { root, run: s.run, now });
  assert.equal(r.code, 2); assert.match(r.line, /^VIDEO FAIL hf at cards/); assert.equal(s.calls.length, 2, 'one retry only');
});

test('no retry for a signal after 5 s or for a normal non-zero exit', () => {
  const root = fixture(); const touch = writeVideo(root, 'hf');
  let s = stub({ touch, results: { 'tools/cards.mjs': [{ status: null, signal: 'SIGKILL', elapsedMs: 5000 }] } });
  let r = runVideo(['--post', 'hf', '--only', 'cards'], { root, run: s.run, now });
  assert.equal(r.code, 2); assert.equal(s.calls.length, 1);
  s = stub({ touch, results: { 'tools/cards.mjs': [{ status: 1, elapsedMs: 100 }] } });
  r = runVideo(['--post', 'hf', '--only', 'cards', '--force'], { root, run: s.run, now });
  assert.equal(r.code, 1); assert.equal(s.calls.length, 1);
  const rec = JSON.parse(readFileSync(join(root, 'animation/hf/video-run.json'), 'utf8'));
  assert.equal('retried' in rec.steps[0], false);
});
