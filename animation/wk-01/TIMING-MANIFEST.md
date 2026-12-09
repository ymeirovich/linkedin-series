# Timing Manifest — Week 1: "The narration comes first"

Every timestamp below is derived from `source/wk01_narration.srt`, never estimated.
Rule applied uniformly: if a Beat Sheet trigger phrase is a full SRT cue's text
or its trailing clause, the beat settles at that cue's **end** time. If the
phrase is a non-trailing clause inside a cue (alone, or sharing the cue with
another beat), the settle time is **interpolated within the cue** by the
character offset of the phrase's end inside the cue's full text, scaled onto
the cue's duration — proportional split, not an even split by beat count.

Total runtime: **62.695s** (last beat, Scene 5 Beat 4 / SRT cue 24 end). This
is the real duration of the narration as recorded — it runs shorter than the
design brief's 74s pre-production estimate; the SRT is ground truth and
overrides that estimate.

## Scene 1 — The question (0.000s–10.271s)

| Beat | Trigger phrase | Timestamp (s) | Source |
|---|---|---|---|
| 1 | "whether someone's AI workflow is real" | 3.800 | cue 1 end |
| 2 | "What happens when the narration changes" | 5.960 | cue 2 end |
| 3 | "don't like the answer" | 10.271 | cue 4 end |

## Scene 2 — The wrong direction (11.471s–23.602s)

| Beat | Trigger phrase | Timestamp (s) | Source |
|---|---|---|---|
| 1 | "Most teams redo the animation" | 13.951 | cue 5 end |
| 2 | "never derived from anything" *(see mismatch note)* | 17.310 | cue 6 end |
| 3 | "hand-fitted to a voice track" | 20.031 | cue 7 end |
| 4 | "happens all over again" *(see mismatch note)* | 21.769 | cue 8 end |

**Design-brief mismatches (per build brief §2c):** the Beat Sheet phrases
"never derived from anything" (Beat 2) and "happens all over again" (Beat 4)
do not appear verbatim in the SRT or the Avatar Script. The Avatar Script's
actual wording was used instead:
- Beat 2 → "was never derived correctly" (cue 6: "Which means the animation
  input was never derived correctly.")
- Beat 4 → "the fitting happens again" (cue 8: "Change the voice, and the
  fitting happens again.")

The design brief file itself was not modified — this substitution lives only
in the build (`shared/timing.js`) and here.

## Scene 3 — What a beat is (23.602s–37.753s)

| Beat | Trigger phrase | Timestamp (s) | Source |
|---|---|---|---|
| 1 | "you construct the animation into Beats" | 26.562 | cue 10 end |
| 2 | "each change of concept" | 29.042 | cue 11 end |
| 3 | "the animation moves and then stops" | 31.761 | cue 12 end |
| 4 | "When settled, that's a beat" | 32.866 | cue 13 end |
| 5 | "a timeline of four markers" | 35.155 | interpolated within cue 14 |
| 6 | "Each move is a beat" | 37.753 | cue 15 end |

Note on Beat 5: this phrase is a non-trailing clause of cue 14 ("Say you have
a timeline of four markers, and you move a circle along it.") — more text
follows it in the cue, so its settle time is interpolated by character
offset rather than taken as the cue's end.

Note on Beat 6 (design interpretation, not a timing estimate): the Beat Sheet
describes markers 2, 3, 4 each lighting with labels "beat 1", "beat 2", "beat
3" across Beats 3–5, then Beat 6 adds a "beat 4" label with no described
circle motion. The build places this fourth label on marker 1 (the only
marker left unlabelled), completing the set of four exactly as Beat 6's text
requires ("all four labels hold lit"). This is a layout decision, not a
timing substitution — Beat 6's timestamp itself is a plain cue-end value.

## Scene 4 — The subtitle file drives it (38.954s–53.477s)

| Beat | Trigger phrase | Timestamp (s) | Source |
|---|---|---|---|
| 1 | "give the SRT to the AI model" | 41.268 | interpolated within cue 16 |
| 2 | "time the animation to the narration beats" | 45.194 | cue 16 end |
| 3 | "moves when the words say it moves" | 47.580 | cue 17 end |
| 4 | "Re-record the script" | 49.215 | interpolated within cue 18 |
| 5 | "the composition follows" | 52.770 | cue 18 end |
| 6 | "No re-fitting" | 53.477 | cue 19 end |

Cue 16 (38.954–45.194) carries both Beat 1 and Beat 2; cue 18 (47.890–52.770)
carries both Beat 4 and Beat 5. Both splits were computed by character offset
of each phrase inside its cue's full text, per the build brief's explicit
worked example — re-derived independently against the parsed SRT rather than
trusting the brief's own illustrative numbers.

The four on-screen "old" timecodes in this scene are the real settle
timestamps this build computed for Scene 3's four marker-lighting events
(37.753 / 31.761 / 32.866 / 35.155, matching markers 1–4 respectively). The
"re-recorded" values shown after Beat 4 (37.219 / 31.298 / 32.312 / 34.617)
are **illustrative only** — no second SRT export exists for this build, so
they are not claimed as derived timing; they exist to sell the "re-record →
timings update" idea the scene is making.

## Scene 5 — The gap (53.477s–62.695s)

| Beat | Trigger phrase | Timestamp (s) | Source |
|---|---|---|---|
| 1 | "Anyone can generate a training module" | 55.859 | interpolated within cue 20 |
| 2 | "that same quality consistently" | 59.476 | cue 21 end |
| 3 | "most of the actual job" | 61.476 | cue 22 end |
| 4 | "I built for it" | 62.695 | cue 24 end |

Beat 3's design-brief hold duration (800ms) is an explicit authored value in
the design brief itself, not a timing derivation — it is implemented as a
deliberate absence of motion between Beats 2 and 3's settle points, which the
scene's own copy of the timeline honors without needing a separate tween.

## Coverage

- 24 of 24 beats mapped to a derived timestamp (cue-end or interpolated).
- 0 beats marked `[NEEDS TIMING]`.
- 2 Scene 2 trigger-phrase mismatches between the Beat Sheet and the
  Avatar Script / SRT, resolved per the build brief and documented above.
