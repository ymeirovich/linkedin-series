# FOCA Design Brief — Week 2: "Fix the root, not the leaf"

**Series:** Personal LinkedIn/Substack — NOT SysAid. Personal brand tokens only.
**Target duration:** 65s (162 narration words @ ~150 wpm)
**Scenes:** 5 · **Recordings:** 0 · **Avatar:** n/a (see Avatar Compositing)
**Token set:** `brand/personal_tokens_v1_0.css` (`--yz-*`). SysAid `--sa-*` tokens are PROHIBITED in this series.
**Two-File Rule:** narration import file is `foca-narration-import.md` — never paste this document into Synthesia.

**Objective:** Teach the viewer the root/leaf mechanism — patching a downstream document fixes what you can see and leaves the source wrong — and show that fixing the reference and regenerating is what actually closes the gap.

**Scope:** Video carries the root/leaf mechanism only. The registry-drift story, the producer/verifier habit, and the unsolved-gap admission are Substack-only.

**Source note:** Scenes 3 and 4 are built on the tree metaphor and the root/leaf language from the Week 2 Substack post. Same example, same words where possible — the video and the post should reinforce each other, not paraphrase each other.

---

## Scene 1 [Foundation]: The question

**2. Badge:** Foundation

**3. Visual Direction:** Full-bleed `--yz-ink`. Centred single line in `--yz-font-display` 500, `--yz-fg`, ~92px. Text: *Which document is actually wrong?* Question mark set in `--yz-signal`. Nothing else in frame. Hold on black for 400ms before type appears.

**4. Avatar Script (28 words):** "Say you find a mistake in a document. Do you fix the one you're looking at, or the one it came from? Most people fix the one they're looking at."

**5. Production Notes:** One idea, one line. No subtitle beneath it. `[ANIMATION CANDIDATE — pending production decision]` · Fallback: static title card, same type spec.

**6. Avatar Compositing:** **AUDIO-ONLY** — no avatar. HyperFrames fills the frame; Synthesia supplies authoritative audio and captions only.

**7. Animation Beat Sheet:**
- Beat 1 | "you find a mistake in a document" | line fades up, 420ms, `--yz-ease`
- Beat 2 | "Do you fix the one you're looking at" | question mark strikes to `--yz-signal`, `--yz-dur-fast`
- Beat 3 | "fix the one they're looking at" | full line dims to `--yz-muted`, holds

**8. Timing Source:** Synthesia SRT, Scene 1.

**9. HyperFrames Token Spec:** bg `--yz-ink #101114`; type `--yz-fg #F5F3EF`, `--yz-muted #8A8F98`; accent `--yz-signal #38E8FF`; font `--yz-font-display`; motion `--yz-ease` / `--yz-dur-base 240ms`. No gradient, no shadow.

**10. Sync Checkpoint:** `[ ] SRT exported · [ ] beats mapped · [ ] build spec · [ ] composition` — sign-off: ______

---

## Scene 2 [Concept]: The wrong direction

**2. Badge:** Concept

**3. Visual Direction:** A simple tree: one root node top-center, three leaf nodes below it connected by hairline `--yz-rule` branches. All four nodes glow `--yz-break` (wrong). On the final beat, only one leaf node patches to `--yz-fg` (fixed) — the root and the other two leaves stay lit `--yz-break`.

**4. Avatar Script (32 words):** "The obvious move is to fix the one that's open. It's right there. The fix takes ten seconds. But the document underneath it is still wrong, and so is everything else it fed."

**5. Production Notes:** The one leaf turning "fixed" while the root and siblings stay red is the whole point — make the false relief legible before the camera reveals it's false. `[ANIMATION CANDIDATE]` · Fallback: static tree diagram, one leaf green, root and two leaves red.

**6. Avatar Compositing:** **AUDIO-ONLY**

**7. Animation Beat Sheet:**
- Beat 1 | "fix the one that's open" | tree draws in, hairline branches first, all four nodes unlit
- Beat 2 | "It's right there" | one leaf node highlights `--yz-muted`
- Beat 3 | "The fix takes ten seconds" | that leaf patches to `--yz-fg`, quick snap, `--yz-dur-fast`
- Beat 4 | "everything else it fed" | root and remaining two leaves pulse `--yz-break`, unresolved

**8. Timing Source:** Synthesia SRT, Scene 2.

**9. HyperFrames Token Spec:** bg `--yz-ink`; panels `--yz-panel #1A1C21`; strokes `--yz-rule #2A2D33`; wrong-state `--yz-break #FF3D8B`; fixed-state `--yz-fg #F5F3EF`; motion `--yz-ease-in` for the false-fix snap (deliberately harsher than `--yz-ease`).

**10. Sync Checkpoint:** `[ ] SRT exported · [ ] beats mapped · [ ] build spec · [ ] composition` — sign-off: ______

---

## Scene 3 [Concept]: What upstream means

**2. Badge:** Concept

**3. Visual Direction:** Same tree, cleared to unlit. The root node is labelled `reference`, `--yz-font-mono`, small caps. The three leaves are labelled `brief`, `outline`, `script`. On the narration's mention of the root, it pulses `--yz-signal`; branches light in sequence root-to-leaf, `--yz-signal-dim`, as each leaf is named as "grown from it."

**4. Avatar Script (38 words):** "Every document comes from the same small set of references. Picture it as a tree. The reference is the root. Every brief, outline, and script is a leaf grown from that root. Fix the root, and every leaf grown from it follows."

**5. Production Notes:** This is the teaching scene and the one people will screenshot. The root-to-leaf light sequence must read as inheritance, not decoration. `[ANIMATION CANDIDATE — pending production decision]` · Fallback: static labelled tree, root and three leaves.

**6. Avatar Compositing:** **AUDIO-ONLY**

**7. Animation Beat Sheet:**
- Beat 1 | "the same small set of references" | root node appears, labelled `reference`
- Beat 2 | "Picture it as a tree" | three branches draw down from root, unlit
- Beat 3 | "The reference is the root" | root pulses `--yz-signal`
- Beat 4 | "a leaf grown from that root" | leaves appear one at a time, labelled `brief` / `outline` / `script`, branches light `--yz-signal-dim` as each appears
- Beat 5 | "every leaf grown from it follows" | all three branches lit simultaneously, hold

**8. Timing Source:** Synthesia SRT, Scene 3.

**9. HyperFrames Token Spec:** bg `--yz-ink #101114`; rule + unlit branches `--yz-rule #2A2D33`; root/leaf fill `--yz-panel #1A1C21`; lit branches `--yz-signal-dim #1B7F90`; root pulse `--yz-signal #38E8FF`; labels `--yz-font-mono` 12px `--yz-fg`; travel `--yz-ease` `--yz-dur-fast 160ms`, hold ≥ 400ms.

**10. Sync Checkpoint:** `[ ] SRT exported · [ ] beats mapped · [ ] build spec · [ ] composition` — sign-off: ______
*The root-to-leaf light order must match the narration's own leaf order (brief, outline, script). If the animation names them out of sync with the voice, the scene disproves itself on camera.*

---

## Scene 4 [Concept]: Fix the root, and it propagates

**2. Badge:** Concept

**3. Visual Direction:** Same labelled tree, held from Scene 3, all four nodes now `--yz-break` (the mistake, restored). On the narration's fix action, the root patches to `--yz-fg` in one clean beat, and the fix travels down each branch in sequence — no snapping, no correction, all three leaves landing on `--yz-fg` in one continuous pass. Deliberately the opposite of Scene 2's single-leaf false fix.

**4. Avatar Script (36 words):** "Fix the reference once, and regenerate everything under it. Slower, the first time. After that, every leaf is correct because of how it was made — not because someone remembered to go check it by hand."

**5. Production Notes:** Reuse Scene 2's tree geometry so the contrast reads as direction, not pacing. The propagation must feel effortless in one pass — that ease is the argument. `[ANIMATION CANDIDATE]` · Fallback: static tree, all four nodes green.

**6. Avatar Compositing:** **AUDIO-ONLY**

**7. Animation Beat Sheet:**
- Beat 1 | "Fix the reference once" | root patches `--yz-break` to `--yz-fg`, `--yz-dur-base`
- Beat 2 | "regenerate everything under it" | fix travels down first branch, leaf 1 patches to `--yz-fg`
- Beat 3 | "Slower, the first time" | fix continues down branches 2 and 3 in sequence, leaves patch to `--yz-fg`
- Beat 4 | "correct because of how it was made" | all three leaves lit, branches glow `--yz-signal-dim`, hold
- Beat 5 | "someone remembered to go check it by hand" | full tree settles, no further motion

**8. Timing Source:** Synthesia SRT, Scene 4.

**9. HyperFrames Token Spec:** as Scene 3, plus wrong-state `--yz-break #FF3D8B` (opening state only); fixed-state `--yz-fg #F5F3EF`; propagation `--yz-signal-dim #1B7F90`; re-flow `--yz-ease` `--yz-dur-slow 420ms`. No `--yz-break` remaining after beat 1. Signal coverage under ~8% of frame area.

**10. Sync Checkpoint:** `[ ] SRT exported · [ ] beats mapped · [ ] build spec · [ ] composition` — sign-off: ______
*The propagation order (root, then leaf 1, then leaves 2 and 3) must come from the actual SRT word timings, not an estimate. This is the scene demonstrating its own claim — eyeballed timing makes the video a lie.*

---

## Scene 5 [Action]: The gap

**2. Badge:** Action

**3. Visual Direction:** Return to full-bleed `--yz-ink`, no diagram. Two stacked lines, `--yz-font-display`, ~68px. Line 1 in `--yz-muted`: *The document you're staring at is rarely the mistake.* Line 2 in `--yz-fg`: *The mistake is one document upstream, and it's still there.* Final beat: everything drops away except a single mono line, bottom-left, `--yz-muted` — the Substack handle.

**4. Avatar Script (28 words):** "The document you're staring at is rarely the mistake. It's one document upstream, and it's still there. I stopped fixing documents. I fix whatever generates them, every time."

**5. Production Notes:** End on stillness. No logo animation, no outro sting, no call-to-action card. `[ANIMATION CANDIDATE]` · Fallback: static two-line end card.

**6. Avatar Compositing:** **AUDIO-ONLY**

**7. Animation Beat Sheet:**
- Beat 1 | "rarely the mistake" | line 1 fades up `--yz-muted`
- Beat 2 | "one document upstream, and it's still there" | line 2 fades up `--yz-fg`; "upstream" carries `--yz-signal`
- Beat 3 | "I stopped fixing documents" | hold, no motion, 800ms
- Beat 4 | "every time" | lines fade, mono handle fades up bottom-left

**8. Timing Source:** Synthesia SRT, Scene 5.

**9. HyperFrames Token Spec:** bg `--yz-ink`; `--yz-fg`, `--yz-muted`, single `--yz-signal` word; `--yz-font-display` body, `--yz-font-mono` handle; motion `--yz-ease` / `--yz-dur-slow 420ms` on fades.

**10. Sync Checkpoint:** `[ ] SRT exported · [ ] beats mapped · [ ] build spec · [ ] composition` — sign-off: ______

---

## Preflight

- [ ] Geist, Geist Mono woff2 present locally — silent fallback to `system-ui` otherwise
- [ ] `--sa-*` token grep returns zero hits in the composition
- [ ] Signal coverage under ~8% of frame area, per scene
- [ ] No SysAid product UI, no customer names, no colleague names in any frame
- [ ] No version-number strings (e.g. "v1.2") anywhere in frame — process only, not release history
- [ ] Scenes 3 and 4: root/leaf light order and propagation timing derived from SRT, never estimated
- [ ] `--yz-break` magenta appears only in Scenes 2 (opening) and 4 (opening state, resolved by beat 1)
- [ ] Captions burned in — LinkedIn autoplays muted
