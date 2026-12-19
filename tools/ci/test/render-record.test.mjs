// @ts-check
// Purpose: tests for tools/ci/render-record.mjs: the renderer, pin and hyperframes check result in the record, and its exit codes (0 pass, 1 a check failed, 2 error).
// Usage: node --test tools/ci/test/render-record.test.mjs   (the end-to-end cases need ffmpeg; they are skipped without it)
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { exitFor, recordVideo, rendererFields } from '../render-record.mjs';

const HAVE_FFMPEG = spawnSync('ffmpeg', ['-version']).status === 0;

/** A repo root with a hyperframes post `hf` and a custom post `cu`, each with an index.html. @returns {string} */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'render-record-'));
  const w = (/** @type {string} */ rel, /** @type {string} */ body) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), body); };
  w('config/video.json', JSON.stringify({ hyperframesVersion: '9.8.7', fps: 24, defaultRenderer: 'hyperframes', renderers: { cu: 'custom' } }));
  w('config/posts.json', JSON.stringify({ posts: [{ slug: 'hf', animation: 'animation/hf' }, { slug: 'cu', animation: 'animation/cu' }] }));
  w('animation/hf/index.html', '<html></html>'); w('animation/cu/index.html', '<html></html>');
  return root;
}
/** A 2 s video with audio and moving picture, so frame 0 and the last frame are not blank. @param {string} path */
function makeVideo(path) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10:duration=2', '-f', 'lavfi', '-i', 'sine=duration=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path]);
}

test('exitFor is 0 only when every check is true', () => {
  assert.equal(exitFor({ a: true, b: true }), 0);
  assert.equal(exitFor({ a: true, b: false }), 1);
  assert.equal(exitFor({}), 0);
});

test('rendererFields: a hyperframes post gets the pin, the check result and its hash; a custom post gets neither check field', () => {
  const root = fixture(); const hf = join(root, 'animation/hf'); const cu = join(root, 'animation/cu');
  assert.deepEqual(rendererFields(root, 'hf', hf), { renderer: 'hyperframes', hyperframesPin: '9.8.7', checks: { hyperframesCheck: false } }, 'no check file: false');
  writeFileSync(join(hf, 'hyperframes-check.json'), '{"ok":false}');
  assert.equal(rendererFields(root, 'hf', hf).checks.hyperframesCheck, false);
  writeFileSync(join(hf, 'hyperframes-check.json'), 'not json');
  assert.equal(rendererFields(root, 'hf', hf).checks.hyperframesCheck, false);
  writeFileSync(join(hf, 'hyperframes-check.json'), '{"ok":true}');
  const f = rendererFields(root, 'hf', hf);
  assert.equal(f.checks.hyperframesCheck, true); assert.match(String(f.hyperframesCheckSha256), /^[0-9a-f]{64}$/);
  writeFileSync(join(cu, 'hyperframes-check.json'), '{"ok":true}');
  assert.deepEqual(rendererFields(root, 'cu', cu), { renderer: 'custom', hyperframesPin: '9.8.7', checks: {} });
});

test('recordVideo: usage, a missing video, an unknown post and a missing config are exit 2', () => {
  const root = fixture();
  assert.equal(recordVideo([], root).code, 2);
  assert.equal(recordVideo(['--post', 'hf', '--video', join(root, 'nope.mp4')], root).code, 2);
  writeFileSync(join(root, 'v.mp4'), 'x');
  assert.equal(recordVideo(['--post', 'zzz', '--video', join(root, 'v.mp4')], root).code, 2);
  writeFileSync(join(root, 'config/video.json'), '{}');
  assert.equal(recordVideo(['--post', 'hf', '--video', join(root, 'v.mp4')], root).code, 2);
});

test('recordVideo on a hyperframes post: exit 0 with a passing check; exit 1 with a failed or missing one, and the record is still written', { skip: !HAVE_FFMPEG }, () => {
  const root = fixture(); const hf = join(root, 'animation/hf'); const mp4 = join(root, 'hf.mp4'); makeVideo(mp4);
  const rec = () => JSON.parse(readFileSync(join(hf, 'render-record.json'), 'utf8'));
  writeFileSync(join(hf, 'hyperframes-check.json'), '{"ok":true}');
  let r = recordVideo(['--post', 'hf', '--video', mp4], root);
  assert.equal(r.code, 0, r.line); assert.match(r.line, /all render checks pass/);
  assert.equal(rec().renderer, 'hyperframes'); assert.equal(rec().hyperframesPin, '9.8.7');
  assert.equal(rec().checks.hyperframesCheck, true); assert.match(rec().hyperframesCheckSha256, /^[0-9a-f]{64}$/);
  const before = rec().compositionSha256;
  writeFileSync(join(hf, 'hyperframes-check.json'), '{"ok":false}');
  r = recordVideo(['--post', 'hf', '--video', mp4], root);
  assert.equal(r.code, 1); assert.match(r.line, /FAILED: hyperframesCheck/);
  assert.equal(rec().checks.hyperframesCheck, false); assert.equal(rec().compositionSha256, before, 'the check output is not part of the composition hash');
});

test('recordVideo on a custom post: no hyperframes fields, exit 0', { skip: !HAVE_FFMPEG }, () => {
  const root = fixture(); const mp4 = join(root, 'cu.mp4'); makeVideo(mp4);
  const r = recordVideo(['--post', 'cu', '--video', mp4], root);
  assert.equal(r.code, 0, r.line);
  const rec = JSON.parse(readFileSync(join(root, 'animation/cu/render-record.json'), 'utf8'));
  assert.equal(rec.renderer, 'custom'); assert.equal(rec.hyperframesPin, '9.8.7');
  assert.equal('hyperframesCheck' in rec.checks, false); assert.equal('hyperframesCheckSha256' in rec, false);
});
