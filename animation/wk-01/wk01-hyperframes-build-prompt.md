MODEL: Sonnet (rule-following execution — parsing + spec-conformant build, not creative work)
MODE: EXECUTE — build, don't ask
OUTPUT: A HyperFrames-style animation (HTML/CSS/GSAP) for the Week 1 LinkedIn video,
        timed from the real Synthesia SRT export — never estimated.
ROOT: /Users/yitzchak.meirovich/Documents/LinkedIn Series/animation/wk-01

CONTEXT — read all four before building, in this order
  source/wk01_narration.srt ................. the real Synthesia export. Ground
                                              truth for every timestamp. Never
                                              estimate a beat time a cue boundary
                                              can supply.
  ../../drafts/wk-01/foca-design-brief.md .... scene-by-scene Visual Direction,
                                              Avatar Script, Animation Beat Sheet,
                                              and HyperFrames Token Spec for all
                                              5 scenes. Build exactly these scenes,
                                              nothing else.
  ../../brand/personal_tokens_v1_0.css ....... --yz-* tokens only. No --sa-* tokens
                                              anywhere, in code or in rendered text.
  ../../voice-profile.md ..................... tone context only. Does not affect
                                              the animation build.

TASK

1. Parse source/wk01_narration.srt into cues: {index, start_seconds, end_seconds, text}.

2. For every entry in every scene's Animation Beat Sheet, compute a settle timestamp:
   a. If the quoted trigger phrase is a full cue's text, or its trailing clause,
      use that cue's END time.
   b. If two beats share one cue, split the cue's duration proportionally by the
      character offset of each phrase inside the cue's text — not evenly by beat
      count. This happens at minimum in Scene 4: cue 16 (38.954–45.194) covers both
      "give the SRT to the AI model" and "time the animation to the narration
      beats"; cue 18 (47.890–52.770) covers both "Re-record the script" and "the
      composition follows." Verify against the parsed SRT rather than trusting
      these numbers — re-derive them yourself.
   c. Two Beat Sheet trigger phrases in Scene 2 do not appear verbatim in either
      the Avatar Script or the SRT: "never derived from anything" and "happens all
      over again." Treat the Avatar Script as ground truth over the Beat Sheet's
      paraphrase in these two cases. Locate the nearest SRT cue by the Avatar
      Script's actual wording ("was never derived correctly" / "the fitting
      happens again"), use that cue's end time, and call out both mismatches by
      name in your completion report — do not silently correct the design brief
      file itself.

3. Build one HTML file per scene — scene-1.html … scene-5.html — plus an index.html
   that sequences all five with a single GSAP master timeline driven by the
   timestamps computed in step 2. Each scene must implement its Visual Direction
   and Animation Beat Sheet exactly as written in the design brief — same node
   count, same motion description, same hold durations.

4. Pull every color, spacing, radius, and motion-timing value from
   ../../brand/personal_tokens_v1_0.css. Link or inline its :root block; do not
   hardcode a value the token file already defines.

5. Enforce the rules embedded in that token file's own comments: signal
   (`--yz-signal`) under ~8% of frame area per scene; no gradients, no shadows;
   `--yz-radius` (4px) on every panel; `--yz-font-mono` reserved for filenames,
   timecodes, and data labels only; if Geist / Geist Mono aren't present as local
   woff2 files, fall back to system-ui and print a console warning — do not fail
   silently.

6. Write TIMING-MANIFEST.md in this folder: one row per beat — scene, beat text,
   computed timestamp in seconds, and source ("cue N end" or "interpolated within
   cue N").

7. Write preview.md: how to open index.html in a browser and scrub the timeline
   (a plain `open index.html` is enough if the composition needs no local server;
   note if it does and why).

CONSTRAINTS
  - No SysAid product UI, no --sa-* tokens, anywhere — code or rendered text.
  - No version-number strings in any visible frame.
  - No customer name, colleague name, or tenant hostname in any frame or filename.
  - Scenes 3 and 4 explicitly claim SRT-derived timing in their own sync-checkpoint
    notes. If any beat in those two scenes ends up on an estimated or rounded time
    instead of a real cue boundary or a proportional interpolation, STOP and report
    which beat and why — do not ship a scene that contradicts its own argument.
  - Do not touch, read from, or write to anything under `Admin Course Dev/` or
    `animation_assets/`. This build is fully self-contained in this folder.
  - Do not publish, upload, or send this anywhere. Local build only.

STOP CONDITIONS
  - source/wk01_narration.srt missing or unparseable → halt, report the exact path.
  - ../../drafts/wk-01/foca-design-brief.md missing, or its scene count isn't 5 →
    halt, report what's missing.
  - A Beat Sheet trigger phrase can't be located in the SRT even approximately
    (beyond the two named Scene 2 exceptions) → build every other beat, mark that
    one `[NEEDS TIMING]` in the manifest, do not guess a number.

COMPLETION SIGNAL
  File paths for all outputs (5 scene files, index.html, TIMING-MANIFEST.md,
  preview.md), a one-line count of beats mapped vs. `[NEEDS TIMING]`, and the two
  Scene 2 Avatar-Script/Beat-Sheet mismatches called out explicitly.
