// @ts-check
// Purpose: after a render, measure the video and write render-record.json beside its composition, so CI can verify a
//          video that is not in git: file hash, duration, audio, frame 0 and last frame not blank, composition hash.
// Usage: node tools/ci/render-record.mjs --post <slug> --video <path to mp4>   (needs ffmpeg and ffprobe on PATH)
//         For a hyperframes post (config/video.json) it also records the renderer, the pin and whether hyperframes-check.json shows a pass.
// Output: <animation dir>/render-record.json; one summary line. Exit 0 all checks pass, 1 a check failed (the record is still written), 2 error.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compositionHash, loadPosts, sha256File } from './lib.mjs';
import { loadVideoConfig, readCheckPass } from '../video/run.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Standard deviation of grey levels; a title card with text is well above 3, a black or flat frame is near 0.
 * @param {Buffer} buf */
export function greyStdDev(buf) {
  if (buf.length === 0) return 0;
  let sum = 0;
  for (const b of buf) sum += b;
  const mean = sum / buf.length;
  let sq = 0;
  for (const b of buf) sq += (b - mean) ** 2;
  return Math.sqrt(sq / buf.length);
}

/** @param {string} video @param {string[]} seek ffmpeg arguments placed before -i */
function frameStd(video, seek) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', ...seek, '-i', video, '-frames:v', '1', '-vf', 'scale=64:36,format=gray', '-f', 'rawvideo', '-'],
    { maxBuffer: 1 << 20 });
  return greyStdDev(buf);
}

/** The renderer, the pin and, for a hyperframes post only, the check result. A custom post gets neither check field.
 *  @param {string} root @param {string} slug @param {string} anim the post's animation folder
 *  @returns {{renderer: string, hyperframesPin: string, hyperframesCheckSha256?: string, checks: Record<string, boolean>}} */
export function rendererFields(root, slug, anim) {
  const cfg = loadVideoConfig(root);
  const renderer = cfg.renderers[slug] || cfg.defaultRenderer;
  if (renderer !== 'hyperframes') return { renderer, hyperframesPin: cfg.hyperframesVersion, checks: {} };
  const file = join(anim, 'hyperframes-check.json');
  const have = existsSync(file);
  return {
    renderer, hyperframesPin: cfg.hyperframesVersion,
    ...(have ? { hyperframesCheckSha256: sha256File(file) } : {}),
    checks: { hyperframesCheck: have && readCheckPass(file) === true },
  };
}

/** Exit code for a record's checks: 1 when any is not true, else 0. @param {Record<string, boolean>} checks */
export const exitFor = checks => (Object.values(checks).every(v => v === true) ? 0 : 1);

/** @param {string[]} argv @param {string} root @returns {{code: number, line: string}} */
export function recordVideo(argv, root) {
  const arg = (/** @type {string} */ name) => { const i = argv.indexOf(name); return i === -1 ? null : argv[i + 1]; };
  const slug = arg('--post');
  const video = arg('--video');
  if (!slug || !video) return { code: 2, line: 'usage: node tools/ci/render-record.mjs --post <slug> --video <mp4>' };
  if (!existsSync(video)) return { code: 2, line: `video not found: ${video}` };
  const post = loadPosts(root).find(p => p.slug === slug);
  if (!post || !post.animation) return { code: 2, line: `no post "${slug}" with an animation dir in config/posts.json` };
  const anim = join(root, post.animation);
  /** @type {ReturnType<typeof rendererFields>} */ let rf;
  try { rf = rendererFields(root, slug, anim); } catch (e) { return { code: 2, line: `config/video.json: ${/** @type {Error} */ (e).message}` }; }

  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', video], { encoding: 'utf8' }));
  const durationSec = Math.round(Number(probe.format.duration) * 100) / 100;
  const hasAudio = (probe.streams || []).some((/** @type {any} */ s) => s.codec_type === 'audio');
  const frame0 = frameStd(video, []);
  const last = frameStd(video, ['-sseof', '-0.5']);

  const { checks: renderChecks, ...renderFields } = rf;
  const rec = {
    video: basename(video),
    sha256: sha256File(video),
    bytes: statSync(video).size,
    durationSec,
    compositionSha256: compositionHash(anim),
    recordedAt: new Date().toISOString(),
    ...renderFields,
    measures: { frame0GreyStdDev: Math.round(frame0 * 10) / 10, lastFrameGreyStdDev: Math.round(last * 10) / 10 },
    checks: { frame0NotBlank: frame0 > 3, lastFrameNotBlank: last > 3, hasAudio, ...renderChecks },
  };
  writeFileSync(join(anim, 'render-record.json'), `${JSON.stringify(rec, null, 2)}\n`);
  const failedChecks = Object.entries(rec.checks).filter(([, v]) => !v).map(([k]) => k);
  return { code: exitFor(rec.checks), line: `${post.animation}/render-record.json · ${durationSec}s · ${failedChecks.length ? `FAILED: ${failedChecks.join(', ')}` : 'all render checks pass'}` };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = recordVideo(process.argv.slice(2), ROOT);
  console.log(r.line);
  process.exit(r.code);
}
