/*
 * HF_BEATS — beat settle timestamps derived from source/wk01_narration.srt.
 * Every number here is computed, never estimated: either a cue's END time
 * (trigger phrase is a full cue's text or its trailing clause) or a value
 * interpolated within a cue by the character offset of the trigger phrase
 * (used when a cue carries more than one beat, or the phrase is a non-trailing
 * clause inside a longer cue). See TIMING-MANIFEST.md for the full derivation
 * table and provenance per beat.
 *
 * Two Scene 2 trigger phrases in the design brief's Beat Sheet do not appear
 * verbatim in the SRT or the Avatar Script ("never derived from anything",
 * "happens all over again"). Per the build brief, the Avatar Script's actual
 * wording is used instead ("was never derived correctly", "the fitting
 * happens again") — flagged inline below and in TIMING-MANIFEST.md.
 */
(function (global) {
  var HF_BEATS = {
    scenes: {
      scene1: {
        start: 0,
        end: 10.271,
        beats: {
          b1: { abs: 3.800, rel: 3.800, source: 'cue 1 end' },
          b2: { abs: 5.960, rel: 5.960, source: 'cue 2 end' },
          b3: { abs: 10.271, rel: 10.271, source: 'cue 4 end' },
        },
      },
      scene2: {
        start: 11.471,
        end: 23.602,
        beats: {
          b1: { abs: 13.951, rel: 2.480, source: 'cue 5 end' },
          b2: {
            abs: 17.310,
            rel: 5.839,
            source: 'cue 6 end',
            note:
              'Beat Sheet phrase "never derived from anything" not verbatim in SRT/Avatar Script; ' +
              'used Avatar Script wording "was never derived correctly" (cue 6).',
          },
          b3: { abs: 20.031, rel: 8.560, source: 'cue 7 end' },
          b4: {
            abs: 21.769,
            rel: 10.298,
            source: 'cue 8 end',
            note:
              'Beat Sheet phrase "happens all over again" not verbatim in SRT/Avatar Script; ' +
              'used Avatar Script wording "the fitting happens again" (cue 8).',
          },
        },
      },
      scene3: {
        start: 23.602,
        end: 37.753,
        beats: {
          b1: { abs: 26.562, rel: 2.960, source: 'cue 10 end' },
          b2: { abs: 29.042, rel: 5.440, source: 'cue 11 end' },
          b3: { abs: 31.761, rel: 8.159, source: 'cue 12 end' },
          b4: { abs: 32.866, rel: 9.264, source: 'cue 13 end' },
          b5: { abs: 35.155, rel: 11.553, source: 'interpolated within cue 14' },
          b6: { abs: 37.753, rel: 14.151, source: 'cue 15 end' },
        },
      },
      scene4: {
        start: 38.954,
        end: 53.477,
        beats: {
          b1: { abs: 41.268, rel: 2.314, source: 'interpolated within cue 16' },
          b2: { abs: 45.194, rel: 6.240, source: 'cue 16 end' },
          b3: { abs: 47.580, rel: 8.626, source: 'cue 17 end' },
          b4: { abs: 49.215, rel: 10.261, source: 'interpolated within cue 18' },
          b5: { abs: 52.770, rel: 13.816, source: 'cue 18 end' },
          b6: { abs: 53.477, rel: 14.523, source: 'cue 19 end' },
        },
      },
      scene5: {
        start: 53.477,
        end: 62.695,
        beats: {
          b1: { abs: 55.859, rel: 2.382, source: 'interpolated within cue 20' },
          b2: { abs: 59.476, rel: 5.999, source: 'cue 21 end' },
          b3: { abs: 61.476, rel: 7.999, source: 'cue 22 end' },
          b4: { abs: 62.695, rel: 9.218, source: 'cue 24 end' },
        },
      },
    },
    totalDuration: 62.695,
  };

  global.HF_BEATS = HF_BEATS;
})(window);
