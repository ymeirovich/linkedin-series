// @ts-check
// Purpose: after a render, measure the video and write render-record.json beside its composition, so CI can verify a
//          video that is not in git: file hash, duration, audio, frame 0 and last frame not blank, composition hash.
// Usage: node tools/ci/render-record.mjs --post <slug> --video <path to mp4>   (needs ffmpeg and ffprobe on PATH)
// Output: <animation dir>/render-record.json; one summary line.
import { execFileSync } from 'node:child_process';
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compositionHash, loadPosts, sha256File } from './lib.mjs';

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

function arg(/** @type {string} */ name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1];
}

function main() {
  const slug = arg('--post');
  const video = arg('--video');
  if (!slug || !video) { console.log('usage: node tools/ci/render-record.mjs --post <slug> --video <mp4>'); process.exit(2); }
  if (!existsSync(video)) { console.log(`video not found: ${video}`); process.exit(2); }
  const post = loadPosts(ROOT).find(p => p.slug === slug);
  if (!post || !post.animation) { console.log(`no post "${slug}" with an animation dir in config/posts.json`); process.exit(2); }
  const anim = join(ROOT, post.animation);

  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', video], { encoding: 'utf8' }));
  const durationSec = Math.round(Number(probe.format.duration) * 100) / 100;
  const hasAudio = (probe.streams || []).some((/** @type {any} */ s) => s.codec_type === 'audio');
  const frame0 = frameStd(video, []);
  const last = frameStd(video, ['-sseof', '-0.5']);

  const rec = {
    video: basename(video),
    sha256: sha256File(video),
    bytes: statSync(video).size,
    durationSec,
    compositionSha256: compositionHash(anim),
    recordedAt: new Date().toISOString(),
    measures: { frame0GreyStdDev: Math.round(frame0 * 10) / 10, lastFrameGreyStdDev: Math.round(last * 10) / 10 },
    checks: { frame0NotBlank: frame0 > 3, lastFrameNotBlank: last > 3, hasAudio },
  };
  writeFileSync(join(anim, 'render-record.json'), `${JSON.stringify(rec, null, 2)}\n`);
  const failedChecks = Object.entries(rec.checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(`${post.animation}/render-record.json · ${durationSec}s · ${failedChecks.length ? `FAILED: ${failedChecks.join(', ')}` : 'all render checks pass'}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
