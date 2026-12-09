# FOCA Design Brief — Week 1: "The narration comes first"

**Series:** Personal LinkedIn/Substack — NOT SysAid. Personal brand tokens only.
**Target duration:** 74s (184 narration words @ ~150 wpm)
**Scenes:** 5 · **Recordings:** 0 · **Avatar:** n/a (see Avatar Compositing)
**Token set:** `brand/personal_tokens_v1_0.css` (`--yz-*`). SysAid `--sa-*` tokens are PROHIBITED in this series.
**Two-File Rule:** narration import file is `foca-narration-import.md` — never paste this document into Synthesia.

**Objective:** Teach the viewer what a beat is, then show that beats timed from the narration's own subtitle file is what makes a production pipeline re-runnable.

**Scope:** Video carries the Beats mechanism only. The three habits, model routing, and the unsolved-stage admission are Substack-only.

**Source note:** Scenes 3 and 4 are built on the Beats explanation and the four-marker worked example from the Week 1 Substack post. Same example, same words where possible — the video and the post should reinforce each other, not paraphrase each other.

---

## Scene 1 [Foundation]: The question

**2. Badge:** Foundation

**3. Visual Direction:** Full-bleed `--yz-ink`. Centred single line in `--yz-font-display` 500, `--yz-fg`, ~96px. Text: *What happens when the narration changes?* Question mark set in `--yz-signal`. Nothing else in frame. Hold on black for 400ms before type appears.

**4. Avatar Script (31 words):** "Here's how I tell whether someone's AI workflow is real. What happens when the narration changes? How do they know the generated output is correct? Most people don't like the answer."

**5. Production Notes:** One idea, one line. Resist any temptation to add a subtitle. `[ANIMATION CANDIDATE — pending production decision]` · Fallback: static title card, same type spec.

**6. Avatar Compositing:** **AUDIO-ONLY** — no avatar. HyperFrames fills the frame; Synthesia supplies authoritative audio and captions only.

**7. Animation Beat Sheet:**
- Beat 1 | "whether someone's AI workflow is real" | line fades up, 420ms, `--yz-ease`
- Beat 2 | "What happens when the narration changes" | question mark strikes to `--yz-signal`, `--yz-dur-fast`
- Beat 3 | "don't like the answer" | full line dims to `--yz-muted`, holds

**8. Timing Source:** Synthesia SRT, Scene 1.

**9. HyperFrames Token Spec:** bg `--yz-ink #101114`; type `--yz-fg #F5F3EF`, `--yz-muted #8A8F98`; accent `--yz-signal #38E8FF`; font `--yz-font-display`; motion `--yz-ease` / `--yz-dur-base 240ms`. No gradient, no shadow.

**10. Sync Checkpoint:** `[ ] SRT exported · [ ] beats mapped · [ ] build spec · [ ] composition` — sign-off: ______

---

## Scene 2 [Concept]: The wrong direction

**2. Badge:** Concept

**3. Visual Direction:** Two labelled nodes on a horizontal axis, `--yz-panel` fills, `--yz-radius` 4px, hairline `--yz-rule` borders. Left node mono-labelled `animation`. Right node mono-labelled `voice track`. An arrow runs right-to-left (animation being fitted *to* the voice). On the final beat the voice node shifts position and the arrow snaps, redrawing — the visual cost of a re-fit.

**4. Avatar Script (34 words):** "Most teams redo the animation. Which means the animation input was never derived correctly. For example, it was hand-fitted to a voice track. Change the voice, and the fitting happens again. A manual process."

**5. Production Notes:** The snap-and-redraw on beat 4 is the whole point of the scene — make it feel like effort, not like a transition. `[ANIMATION CANDIDATE]` · Fallback: static two-node diagram with a broken arrow.

**6. Avatar Compositing:** **AUDIO-ONLY**

**7. Animation Beat Sheet:**
- Beat 1 | "Most teams redo the animation" | both nodes draw in, hairline first then fill
- Beat 2 | "never derived from anything" | arrow draws right-to-left, `--yz-muted`
- Beat 3 | "hand-fitted to a voice track" | arrow endpoints visibly nudge to meet, 3 small corrections
- Beat 4 | "happens all over again" | voice node jumps 120px, arrow snaps, redraws in `--yz-break #FF3D8B`

**8. Timing Source:** Synthesia SRT, Scene 2.

**9. HyperFrames Token Spec:** bg `--yz-ink`; panels `--yz-panel #1A1C21`; strokes `--yz-rule #2A2D33`; labels `--yz-font-mono`, `--yz-muted`; break state `--yz-break #FF3D8B`; motion `--yz-ease-in` for the snap (deliberately harsher than `--yz-ease`).

**10. Sync Checkpoint:** `[ ] SRT exported · [ ] beats mapped · [ ] build spec · [ ] composition` — sign-off: ______

---

## Scene 3 [Concept]: What a beat is

**2. Badge:** Concept

**3. Visual Direction:** Clear the node diagram. A single horizontal timeline rule in `--yz-rule`, spanning the safe width, with four tick markers evenly spaced. A filled circle in `--yz-fg` sits at marker 1. The circle steps marker to marker. It moves, then **settles** — and the settle is what the scene is about, so the stop must be legible: on each settle the marker beneath lights `--yz-signal` and a small mono label appears under it (`beat 1`, `beat 2`, `beat 3`, `beat 4`). Motion between markers is fast; the hold at each marker is long enough to read as a stop.

**4. Avatar Script (50 words):** "To do this, you construct the animation into Beats. A Beat is each change of concept. Usually it's when the animation moves and then stops. When settled, that's a beat. Say you have a timeline of four markers, and you move a circle along it. Each move is a beat."

**5. Production Notes:** This is the teaching scene and the one people will screenshot. The stop matters more than the travel — resist easing that makes the circle glide continuously. `[ANIMATION CANDIDATE — pending production decision]` · Fallback: static timeline with four labelled markers.

**6. Avatar Compositing:** **AUDIO-ONLY**

**7. Animation Beat Sheet:**
- Beat 1 | "you construct the animation into Beats" | timeline rule draws left to right, four markers appear unlit
- Beat 2 | "each change of concept" | circle appears at marker 1
- Beat 3 | "the animation moves and then stops" | circle steps 1→2, holds; marker 2 lights `--yz-signal`, `beat 1` label appears
- Beat 4 | "When settled, that's a beat" | circle steps 2→3, holds; marker 3 lights, `beat 2` appears
- Beat 5 | "a timeline of four markers" | circle steps 3→4, holds; marker 4 lights, `beat 3` appears
- Beat 6 | "Each move is a beat" | `beat 4` appears; all four labels hold lit

**8. Timing Source:** Synthesia SRT, Scene 3.

**9. HyperFrames Token Spec:** bg `--yz-ink #101114`; rule + unlit markers `--yz-rule #2A2D33`; circle `--yz-fg #F5F3EF`; lit markers and beat labels `--yz-signal #38E8FF`; labels `--yz-font-mono` 12px; travel `--yz-ease` `--yz-dur-fast 160ms`, hold ≥ 400ms.

**10. Sync Checkpoint:** `[ ] SRT exported · [ ] beats mapped · [ ] build spec · [ ] composition` — sign-off: ______
*The animation's own beats must be the beats it is describing. If the circle settles off the narration, the scene disproves itself on camera.*

---

## Scene 4 [Concept]: The subtitle file drives it

**2. Badge:** Concept

**3. Visual Direction:** Same timeline, same four markers, held from Scene 3. A subtitle strip fades up beneath it in `--yz-font-mono`, showing real SRT timecodes aligned under each marker. Leader lines in `--yz-signal-dim` connect each timecode to its marker. On the last beat the narration changes: the timecodes update to new values, the markers slide to their new positions, and the circle re-steps the whole timeline in one continuous pass — clean, no snapping, no correction. Deliberately the opposite of Scene 2's repair motion.

**4. Avatar Script (40 words):** "Then give the SRT to the AI model and ask it to time the animation to the narration beats. The circle moves when the words say it moves. Re-record the script, regenerate the timings, and the composition follows. No re-fitting."

**5. Production Notes:** Reuse Scene 2's node-and-arrow motion vocabulary in reverse so the contrast reads as direction, not pacing. The re-flow on the final beat must feel effortless — that ease is the argument. `[ANIMATION CANDIDATE]` · Fallback: static timeline with an SRT strip beneath it.

**6. Avatar Compositing:** **AUDIO-ONLY**

**7. Animation Beat Sheet:**
- Beat 1 | "give the SRT to the AI model" | SRT timecode strip fades up beneath the timeline, `--yz-font-mono`
- Beat 2 | "time the animation to the narration beats" | leader lines draw from each timecode to its marker, `--yz-signal-dim`
- Beat 3 | "moves when the words say it moves" | circle replays all four steps, landing on the displayed timecodes
- Beat 4 | "Re-record the script" | timecode values change in place, `--yz-signal` flash
- Beat 5 | "the composition follows" | markers reposition, circle re-steps the full timeline in one pass
- Beat 6 | "No re-fitting" | hold, everything settled and lit

**8. Timing Source:** Synthesia SRT, Scene 4.

**9. HyperFrames Token Spec:** as Scene 3, plus timecode strip `--yz-font-mono` 12px `--yz-muted #8A8F98`; leaders `--yz-signal-dim #1B7F90`; value-change flash `--yz-signal #38E8FF`; re-flow `--yz-ease` `--yz-dur-slow 420ms`. No `--yz-break` in this scene — magenta belongs to Scene 2 only. Signal coverage under ~8% of frame area.

**10. Sync Checkpoint:** `[ ] SRT exported · [ ] beats mapped · [ ] build spec · [ ] composition` — sign-off: ______
*Beat 3's landings must come from actual SRT word timings, not estimates. This is the scene where the animation demonstrates its own claim — eyeballed ticks make the video a lie.*

---

## Scene 5 [Action]: The gap

**2. Badge:** Action

**3. Visual Direction:** Return to full-bleed `--yz-ink`, no diagram. Two stacked lines, `--yz-font-display`, ~72px. Line 1 in `--yz-muted`: *Anyone can generate a training module.* Line 2 in `--yz-fg`: *Almost nobody can generate that same quality consistently.* Final beat: everything drops away except a single mono line, bottom-left, `--yz-muted` — the Substack handle.

**4. Avatar Script (29 words):** "Anyone can generate a training module now. Almost nobody can generate that same quality consistently. That gap is most of the actual job. I'm lazy. I built for it."

**5. Production Notes:** End on stillness. No logo animation, no outro sting, no call-to-action card. `[ANIMATION CANDIDATE]` · Fallback: static two-line end card.

**6. Avatar Compositing:** **AUDIO-ONLY**

**7. Animation Beat Sheet:**
- Beat 1 | "Anyone can generate a training module" | line 1 fades up `--yz-muted`
- Beat 2 | "that same quality consistently" | line 2 fades up `--yz-fg`; "consistently" carries `--yz-signal`
- Beat 3 | "most of the actual job" | hold, no motion, 800ms
- Beat 4 | "I built for it" | lines fade, mono handle fades up bottom-left

**8. Timing Source:** Synthesia SRT, Scene 5.

**9. HyperFrames Token Spec:** bg `--yz-ink`; `--yz-fg`, `--yz-muted`, single `--yz-signal` word; `--yz-font-display` body, `--yz-font-mono` handle; motion `--yz-ease` / `--yz-dur-slow 420ms` on fades.

**10. Sync Checkpoint:** `[ ] SRT exported · [ ] beats mapped · [ ] build spec · [ ] composition` — sign-off: ______

---

## Preflight

- [ ] Geist, Geist Mono woff2 present locally — silent fallback to `system-ui` otherwise
- [ ] `--sa-*` token grep returns zero hits in the composition
- [ ] Signal coverage under ~8% of frame area, per scene
- [ ] No SysAid product UI, no customer names, no colleague names in any frame
- [ ] Scenes 3 and 4: circle settles and timecode landings derived from SRT, never estimated
- [ ] `--yz-break` magenta appears in Scene 2 only
- [ ] Captions burned in — LinkedIn autoplays muted
