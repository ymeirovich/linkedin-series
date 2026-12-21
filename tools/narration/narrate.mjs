// @ts-check
// Purpose: one measured narration tool. A post's sentences in; narration.wav, timing.js and the loudness/silence
//          measure out. Timing is measured from the TTS audio, never set by hand.
// Usage:   node tools/narration/narrate.mjs <composition dir> [--measure-only]      (npm run narrate -- <dir>)
//          <dir>/narration/sentences.json: { voice?, speed?, ...any key of config/narration.json, sentences: [{id, scene, text, say?, beats?: [phrase]}] }
// Output:  <dir>/narration.wav, <dir>/timing.js (window.<timingGlobal> = {total, voice, scenes, beats, cues}), data-duration in <dir>/index.html (the narration clip = total; the root = total + closing card when the page calls SeriesCards.closing),
//          <dir>/narration.measure.json (the measure result plus wav_sha256; CI rule R32 reads it, the audio stays out of git),
//          and one line on stdout: NARRATION PASS|FAIL total <s>s · <n> sentences · <c> cues · LUFS <x> · TP <y> · silences <k>[ · <reason>]
//          Exit 0 pass, 1 measure failed, 2 error (the reason goes to stderr as NARRATION ERROR <reason>).
// Seams:   settings in config/narration.json (a post's sentences.json overrides); one measure() result; exit 0/1/2; imports node built-ins only.
// Stress:  a sentence that lists stress: [word] is synthesized through the engine's phonemes (is_phonemes=True): the word's stressed syllable
//          carries the primary stress mark (ˈ); same voice and speed; the clip is cached by text + stress. Others go through `hyperframes tts`.
// Beats:   beats[<id>] is each sentence's start; a sentence that lists beats: [phrase] also gets beats["<id>.<n>"], the time its n-th phrase ends.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const CONFIG_PATH = fileURLToPath(new URL('../../config/narration.json', import.meta.url));
const SERIES_CONFIG_PATH = fileURLToPath(new URL('../../config/series.json', import.meta.url));
const VIDEO_CONFIG_PATH = fileURLToPath(new URL('../../config/video.json', import.meta.url));
const TTS_RATE = 24000; // Kokoro's native rate; cached clips and gaps are joined at this rate, then resampled to settings.sampleRate
const SILENCE_NOISE_DB = -40;

/** @typedef {{voice: string, speed: number, gapSentence: number, gapScene: number, leadIn: number, tail: number, captionMaxChars: number, sampleRate: number, loudness_target_lufs: number, true_peak_dbtp: number, min_silence_s: number, timingGlobal: string}} Settings */
/** @typedef {{id: string, scene: string, text: string, say?: string, beats?: string[], stress?: string[]}} Sentence */
/** @typedef {{phonemize: (texts: string[]) => string[], synth: (phonemes: string, out: string, voice: string, speed: number) => void}} Engine */
/** @typedef {{start: number, end: number, text: string}} Cue */
/** @typedef {{total: number, scenes: Record<string, {start: number, end: number}>, beats: Record<string, number>, cues: Cue[]}} Layout */
/** @typedef {{lufs: number, true_peak_dbtp: number, silences: {start: number, end: number}[], pass: boolean, reason: string}} Measure */

/** The pinned HyperFrames package, `hyperframes@<version>` from config/video.json, so a render can be reproduced. @returns {string} */
export function hyperframesSpec() {
  const { hyperframesVersion } = JSON.parse(readFileSync(VIDEO_CONFIG_PATH, 'utf8'));
  if (typeof hyperframesVersion !== 'string' || !hyperframesVersion) throw new NarrationError('config/video.json has no hyperframesVersion');
  return `hyperframes@${hyperframesVersion}`;
}

/** An input problem the caller can fix; the shell turns it into exit 2. */
export class NarrationError extends Error {}

/** @param {number} n */
const r3 = n => +n.toFixed(3);

/** Split one sentence into caption parts of at most `max` chars at word boundaries; a two-part split with a stub second half is rebalanced.
 *  @param {string} text @param {number} max @returns {string[]} */
function captionParts(text, max) {
  const words = text.split(' '); const parts = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > max) { parts.push(cur.trim()); cur = w; } else cur += ' ' + w; }
  parts.push(cur.trim());
  if (parts.length === 2 && parts[1].split(' ').length < 3) {
    const mid = Math.ceil(words.length / 2);
    return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
  }
  return parts;
}

/** The one clock: sentences laid end to end with fixed gaps, scene boundaries, caption cues timed by character share, phrase beats.
 *  @param {Sentence[]} sentences @param {Record<string, number>} durations seconds per sentence id @param {Settings} settings @returns {Layout} */
export function layout(sentences, durations, settings) {
  if (!sentences.length) throw new NarrationError('no sentences');
  let t = settings.leadIn; /** @type {Layout['scenes']} */ const scenes = {}; /** @type {Sentence|null} */ let prev = null;
  /** @type {Record<string, {start: number, len: number}>} */ const at = {}; let prevEnd = 0;
  for (const s of sentences) {
    const len = durations[s.id];
    if (typeof len !== 'number' || !(len > 0)) throw new NarrationError(`no measured duration for sentence ${s.id}`);
    if (prev && prev.scene !== s.scene) t += settings.gapScene - settings.gapSentence;
    if (!scenes[s.scene]) scenes[s.scene] = { start: prev ? t - 0.35 : 0, end: 0 };
    const start = r3(t); prevEnd = r3(t + len);
    at[s.id] = { start, len };
    t = prevEnd + settings.gapSentence; prev = s;
  }
  const total = r3(prevEnd + settings.tail);
  const ids = Object.keys(scenes);
  ids.forEach((id, i) => { scenes[id].end = i < ids.length - 1 ? scenes[ids[i + 1]].start : total; });

  /** @type {Cue[]} */ const cues = []; /** @type {Record<string, number>} */ const beats = {};
  for (const s of sentences) {
    const { start, len } = at[s.id];
    beats[s.id] = start;
    const spoken = s.say || s.text;
    (s.beats || []).forEach((phrase, i) => {
      const idx = spoken.indexOf(phrase);
      if (!phrase || idx < 0) throw new NarrationError(`beat phrase not found in sentence ${s.id}: "${phrase}"`);
      beats[`${s.id}.${i + 1}`] = r3(start + len * ((idx + phrase.length) / spoken.length));
    });
    const parts = captionParts(s.text, settings.captionMaxChars);
    const totalChars = parts.reduce((a, p) => a + p.length, 0); let c0 = 0;
    for (const p of parts) {
      const a = start + len * (c0 / totalChars); c0 += p.length;
      const b = start + len * (c0 / totalChars);
      cues.push({ start: r3(a), end: r3(b), text: p });
    }
  }
  return { total, scenes, beats, cues };
}

/** Silences from ffmpeg silencedetect stderr; a silence still open at the end of the file ends at `duration`.
 *  @param {string} log @param {number} duration @returns {{start: number, end: number}[]} */
export function parseSilences(log, duration) {
  /** @type {{start: number, end: number}[]} */ const out = []; let open = null;
  for (const line of log.split('\n')) {
    const a = line.match(/silence_start:\s*(-?[\d.]+)/); if (a) { open = Math.max(0, parseFloat(a[1])); continue; }
    const b = line.match(/silence_end:\s*(-?[\d.]+)/);
    if (b && open !== null) { out.push({ start: r3(open), end: r3(parseFloat(b[1])) }); open = null; }
  }
  if (open !== null) out.push({ start: r3(open), end: r3(duration) });
  return out;
}

/** @param {string[]} args @returns {string} ffmpeg's stderr */
function ffmpegLog(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new NarrationError(`ffmpeg: ${r.error.message}`);
  if (r.status !== 0) throw new NarrationError(`ffmpeg failed on ${args.join(' ').slice(0, 120)}: ${r.stderr.trim().split('\n').pop()}`);
  return r.stderr;
}

/** @param {string} f @returns {number} seconds */
const duration = f => parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());

/** The PIPELINE measure: integrated loudness and true peak (ebur128), silences of at least min_silence_s inside the speech (silencedetect;
 *  the lead-in and the tail are not speech). Pass: LUFS within ±1 of the target, true peak at or under the ceiling, no silence in the speech.
 *  @param {string} wav @param {Pick<Settings, 'loudness_target_lufs'|'true_peak_dbtp'|'min_silence_s'|'leadIn'|'tail'>} settings @returns {Measure} */
export function measure(wav, settings) {
  if (!existsSync(wav)) throw new NarrationError(`no audio to measure: ${wav}`);
  const eb = ffmpegLog(['-i', wav, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const sum = eb.slice(eb.lastIndexOf('Summary:'));
  const num = (/** @type {RegExp} */ re) => { const m = sum.match(re); if (!m) throw new NarrationError('ebur128 summary not readable'); return m[1] === '-inf' ? -Infinity : parseFloat(m[1]); };
  const lufs = num(/Integrated loudness:\s*\n\s*I:\s+(-?[\d.]+|-inf)\s+LUFS/);
  const tp = num(/True peak:\s*\n\s*Peak:\s+(-?[\d.]+|-inf)\s+dBFS/);
  const dur = duration(wav);
  const sd = ffmpegLog(['-i', wav, '-af', `silencedetect=noise=${SILENCE_NOISE_DB}dB:d=${settings.min_silence_s}`, '-f', 'null', '-']);
  const lo = settings.leadIn, hi = dur - settings.tail;
  const silences = parseSilences(sd, dur)
    .map(s => ({ start: r3(Math.max(s.start, lo)), end: r3(Math.min(s.end, hi)) }))
    .filter(s => s.end - s.start >= settings.min_silence_s);
  let reason = '';
  if (!Number.isFinite(lufs) || Math.abs(lufs - settings.loudness_target_lufs) > 1) reason = `LUFS ${lufs} is not within ±1 of ${settings.loudness_target_lufs}`;
  else if (tp > settings.true_peak_dbtp) reason = `true peak ${tp} dBTP is over ${settings.true_peak_dbtp}`;
  else if (silences.length) reason = `silence ${silences[0].start}–${silences[0].end}s inside the speech`;
  return { lufs, true_peak_dbtp: tp, silences, pass: !reason, reason };
}

/** Defaults from config/narration.json, overridden by the matching keys of the post's sentences.json.
 *  @param {Record<string, unknown>} cfg a parsed sentences.json @returns {Settings} */
export function loadSettings(cfg) {
  const defaults = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
  /** @type {Record<string, unknown>} */ const out = { ...defaults };
  for (const k of Object.keys(defaults)) if (cfg[k] !== undefined) out[k] = cfg[k];
  return /** @type {Settings} */ (out);
}

/** @param {string} dir @returns {{cfg: Record<string, any>, sentences: Sentence[], settings: Settings}} */
function readComposition(dir) {
  const p = join(dir, 'narration', 'sentences.json');
  if (!existsSync(p)) throw new NarrationError(`no narration/sentences.json in ${dir}`);
  const cfg = JSON.parse(readFileSync(p, 'utf8'));
  if (!Array.isArray(cfg.sentences) || !cfg.sentences.length) throw new NarrationError('sentences.json has no sentences');
  return { cfg, sentences: cfg.sentences, settings: loadSettings(cfg) };
}

const VOWELS = /[aeiouAIOWYQɐɑɒæəɚɛɜɝɪɔʊʌɨʉøœɵɤ]/;

/** The word's phonemes with a primary stress mark on its stressed syllable: kept when it has one, a secondary mark is raised,
 *  else the mark goes before the first vowel. Other words are not touched. @param {string} ph @returns {string} */
export function promoteStress(ph) {
  if (ph.includes('ˈ')) return ph;
  if (ph.includes('ˌ')) return ph.replace('ˌ', 'ˈ');
  const m = VOWELS.exec(ph);
  return m ? ph.slice(0, m.index) + 'ˈ' + ph.slice(m.index) : ph;
}

/** The sentence cut at each listed word (its first whole-word match, case ignored): pieces of {text, stressed}.
 *  @param {string} text @param {string[]} stress @returns {{text: string, stressed: boolean}[]} */
export function stressPieces(text, stress) {
  /** @type {{at: number, len: number}[]} */ const hits = [];
  for (const w of stress) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}'])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}'])`, 'giu');
    let m; let found = null;
    while ((m = re.exec(text))) if (!hits.some(h => m && m.index < h.at + h.len && h.at < m.index + w.length)) { found = m; break; }
    if (!found) throw new NarrationError(`stress word "${w}" is not in the spoken text: ${text}`);
    hits.push({ at: found.index, len: w.length });
  }
  hits.sort((a, b) => a.at - b.at);
  /** @type {{text: string, stressed: boolean}[]} */ const out = []; let cur = 0;
  for (const h of hits) {
    if (h.at > cur) out.push({ text: text.slice(cur, h.at), stressed: false });
    out.push({ text: text.slice(h.at, h.at + h.len), stressed: true }); cur = h.at + h.len;
  }
  if (cur < text.length) out.push({ text: text.slice(cur), stressed: false });
  return out;
}

/** Phonemes for a sentence with the listed words stressed: the engine's own phonemizer on each piece, the primary stress on the
 *  listed words. @param {Engine} engine @param {string} text @param {string[]} stress @returns {string} */
export function stressPhonemes(engine, text, stress) {
  const pieces = stressPieces(text, stress).map(p => ({ ...p, text: p.text.trim() })).filter(p => p.text);
  const ph = engine.phonemize(pieces.map(p => p.text));
  if (ph.length !== pieces.length) throw new NarrationError('the engine returned a different number of phoneme strings than pieces');
  let out = '';
  pieces.forEach((p, i) => {
    const part = p.stressed ? promoteStress(ph[i]) : ph[i];
    out += (out && !/^[,.;:!?)\]"”']/.test(p.text) ? ' ' : '') + part;
  });
  return out;
}

/** The Kokoro engine in the TTS Python (HYPERFRAMES_PYTHON), through tools/narration/stress-engine.py. @param {string} py @returns {Engine} */
export function pythonEngine(py) {
  const script = fileURLToPath(new URL('./stress-engine.py', import.meta.url));
  const call = (/** @type {any} */ req) => {
    const r = spawnSync(py, [script], { input: JSON.stringify(req), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    if (r.error || r.status !== 0) throw new NarrationError(`stress engine failed: ${r.error ? r.error.message : r.stderr.trim().split('\n').pop()}`);
    return JSON.parse(r.stdout.trim().split('\n').pop() || 'null');
  };
  return {
    phonemize: texts => call({ op: 'phonemize', texts }),
    synth: (phonemes, out, voice, speed) => { call({ op: 'synth', phonemes, out, voice, speed }); },
  };
}

/** The cached clip of one sentence: narration/<id>_<hash>.wav, the hash over voice, speed, the spoken text and its stress words.
 *  @param {string} dir @param {Sentence} s @param {Settings} settings @returns {string} */
export function clipFile(dir, s, settings) {
  const stress = s.stress && s.stress.length ? `|stress:${s.stress.join(',')}` : '';
  const h = createHash('sha1').update(settings.voice + settings.speed + (s.say || s.text) + stress).digest('hex').slice(0, 8);
  return join(dir, 'narration', `${s.id}_${h}.wav`);
}

/** Length of an audio file in seconds. @param {string} f @returns {number} */
export const clipSeconds = f => duration(f);

/** @param {string} dir @param {Sentence[]} sentences @param {Settings} settings @param {Engine} [injected] the engine for stressed sentences (tests); else the Python engine
 *  @returns {{durations: Record<string, number>, files: Record<string, string>, ttsCalls: number}} */
export function ensureClips(dir, sentences, settings, injected) {
  const py = process.env.HYPERFRAMES_PYTHON || `${process.env.HOME}/.cache/hf-kokoro-venv/bin/python`;
  /** @type {Record<string, number>} */ const durations = {}; /** @type {Record<string, string>} */ const files = {}; let ttsCalls = 0;
  /** @type {Engine | undefined} */ let engine = injected;
  for (const s of sentences) {
    const say = s.say || s.text;
    const f = clipFile(dir, s, settings);
    if (!existsSync(f)) {
      ttsCalls++;
      if (s.stress && s.stress.length) {
        const eng = engine || (engine = pythonEngine(py));
        eng.synth(stressPhonemes(eng, say, s.stress), f, settings.voice, settings.speed);
      } else {
        execFileSync('npx', ['-y', hyperframesSpec(), 'tts', say, '-v', settings.voice, '-s', String(settings.speed), '-o', f, '--json'],
          { env: { ...process.env, HYPERFRAMES_PYTHON: py }, stdio: ['ignore', 'pipe', 'pipe'] });
      }
      // one PCM format so the concat demuxer can join clips and silences
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', f, '-ar', String(TTS_RATE), '-ac', '1', '-c:a', 'pcm_s16le', f + '.tmp.wav']);
      execFileSync('mv', [f + '.tmp.wav', f]);
    }
    durations[s.id] = duration(f); files[s.id] = f;
  }
  return { durations, files, ttsCalls };
}

/** One audio file: clips on the clock with silence between, then loudnorm to the settings.
 *  @param {string} dir @param {Sentence[]} sentences @param {Layout} lay @param {Record<string, number>} durations @param {Record<string, string>} files @param {Settings} settings */
function buildAudio(dir, sentences, lay, durations, files, settings) {
  const nd = join(dir, 'narration'); /** @type {string[]} */ const list = []; let cursor = 0;
  const sil = (/** @type {number} */ d, /** @type {string|number} */ n) => {
    const f = join(nd, `_sil_${n}.wav`);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `anullsrc=r=${TTS_RATE}:cl=mono`, '-t', d.toFixed(3), f]); return f;
  };
  sentences.forEach((s, i) => {
    const start = lay.beats[s.id]; const gap = start - cursor;
    if (gap > 0.001) list.push(sil(gap, i));
    list.push(files[s.id]); cursor = r3(start + durations[s.id]);
  });
  list.push(sil(lay.total - cursor, 'tail'));
  writeFileSync(join(nd, '_concat.txt'), list.map(f => `file '${f.replace(/'/g, `'\\''`)}'`).join('\n'));
  const raw = join(nd, '_raw.wav'); const sr = String(settings.sampleRate);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', join(nd, '_concat.txt'), '-ar', sr, '-ac', '1', raw]);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', raw, '-af', `loudnorm=I=${settings.loudness_target_lufs}:TP=${settings.true_peak_dbtp}:LRA=11`, '-ar', sr, '-ac', '1', join(dir, 'narration.wav')]);
}

/** The closing card's length in seconds (fade + hold), from config/series.json. @param {string} [seriesPath] */
export function closingCardSeconds(seriesPath = SERIES_CONFIG_PATH) {
  const cc = JSON.parse(readFileSync(seriesPath, 'utf8')).closingCard;
  if (!cc || typeof cc.fadeSec !== 'number' || typeof cc.holdSec !== 'number') throw new NarrationError('config/series.json has no closingCard {fadeSec, holdSec}');
  return cc.fadeSec + cc.holdSec;
}

/** Sets the narration clip's data-duration to the total and the composition root's to the total plus the closing card
 * when index.html calls SeriesCards.closing; every other data-duration stays as it is.
 * @param {string} dir @param {Settings} settings @param {Record<string, any>} data @param {string} [seriesPath] */
export function writeTiming(dir, settings, data, seriesPath = SERIES_CONFIG_PATH) {
  writeFileSync(join(dir, 'timing.js'),
    `// GENERATED by tools/narration/narrate.mjs from measured TTS audio. Do not hand-edit.\nwindow.${settings.timingGlobal} = ${JSON.stringify(data, null, 1)};\n`);
  const index = join(dir, 'index.html');
  if (!existsSync(index)) return;
  const html = readFileSync(index, 'utf8');
  const rootTotal = Math.round((data.total + (/SeriesCards\.closing\(/.test(html) ? closingCardSeconds(seriesPath) : 0)) * 1000) / 1000;
  const out = html.replace(/<[a-z]+\b[^>]*>/g, tag => {
    if (/\bdata-composition-id=/.test(tag)) return tag.replace(/data-duration="[0-9.]+"/, `data-duration="${rootTotal}"`);
    if (/\bsrc="narration\.wav"/.test(tag)) return tag.replace(/data-duration="[0-9.]+"/, `data-duration="${data.total}"`);
    return tag;
  });
  writeFileSync(index, out);
}

/** The number of cues in an existing timing.js, 0 when there is none. @param {string} dir @param {Settings} settings */
function cuesIn(dir, settings) {
  const f = join(dir, 'timing.js'); if (!existsSync(f)) return 0;
  /** @type {Record<string, any>} */ const window = {};
  try { vm.runInNewContext(readFileSync(f, 'utf8'), { window }); } catch { return 0; }
  return (window[settings.timingGlobal]?.cues || []).length;
}

/** The measure record CI reads: the measure result plus the hash of the audio it was taken from. @param {string} dir @param {Measure} m */
function writeMeasureRecord(dir, m) {
  const wav_sha256 = createHash('sha256').update(readFileSync(join(dir, 'narration.wav'))).digest('hex');
  writeFileSync(join(dir, 'narration.measure.json'), JSON.stringify({ ...m, wav_sha256 }, null, 2) + '\n');
}

/** @param {string} dir @param {{measureOnly?: boolean}} [opts] @returns {{line: string, code: number, ttsCalls: number, measure: Measure, layout: Layout|null}} */
export function run(dir, opts = {}) {
  const { sentences, settings } = readComposition(dir);
  let ttsCalls = 0; /** @type {Layout|null} */ let lay = null;
  if (!opts.measureOnly) {
    const clips = ensureClips(dir, sentences, settings); ttsCalls = clips.ttsCalls;
    lay = layout(sentences, clips.durations, settings);
    buildAudio(dir, sentences, lay, clips.durations, clips.files, settings);
    writeTiming(dir, settings, { total: lay.total, voice: settings.voice, scenes: lay.scenes, beats: lay.beats, cues: lay.cues });
  }
  const wav = join(dir, 'narration.wav');
  const m = measure(wav, settings);
  writeMeasureRecord(dir, m);
  const total = lay ? lay.total : duration(wav);
  const cues = lay ? lay.cues.length : cuesIn(dir, settings);
  const line = `NARRATION ${m.pass ? 'PASS' : 'FAIL'} total ${total.toFixed(2)}s · ${sentences.length} sentences · ${cues} cues · LUFS ${m.lufs} · TP ${m.true_peak_dbtp} · silences ${m.silences.length}${m.pass ? '' : ` · ${m.reason}`}`;
  return { line, code: m.pass ? 0 : 1, ttsCalls, measure: m, layout: lay };
}

/** @param {string[]} argv */
function main(argv) {
  const measureOnly = argv.includes('--measure-only');
  const dirs = argv.filter(a => !a.startsWith('--'));
  const bad = argv.filter(a => a.startsWith('--') && a !== '--measure-only');
  try {
    if (bad.length || dirs.length !== 1) throw new NarrationError('usage: narrate.mjs <composition dir> [--measure-only]');
    const r = run(resolve(dirs[0]), { measureOnly });
    console.error(`narrate: ${r.ttsCalls} TTS call(s)`);
    console.log(r.line);
    process.exit(r.code);
  } catch (e) {
    console.error(`NARRATION ERROR ${/** @type {Error} */ (e).message}`);
    process.exit(2);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
