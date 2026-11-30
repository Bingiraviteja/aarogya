# Aarogya design, version 2 (the one to build)

This replaces the visual language of docs/DESIGN.md. Its research findings (section 1) and accessibility rules still hold. Behaviour comes from docs/SPEC.md (sections 1, 8, 10).

Three directions were built as working mocks and compared. The build takes the best of each. The mocks are the visual reference; open them in a browser and copy from their HTML, CSS and SVG freely:
- A "Sunlit clinic": design-explore/a/index.html (+ NOTES.md, PNGs)
- B "Kolam": design-explore/b/index.html (+ NOTES.md, PNGs)
- C "Morning light": design-explore/c/index.html (+ NOTES.md, PNGs)

## The decision
**The world is A. The voice is B's kolam. The doctor's brief card borrows from C.**

1. **World, palette, type, illustration: direction A.** Warm cream-to-peach backgrounds with soft organic shapes, hand-drawn SVG spot pictures, rounded cards with real depth, the clinic scene on the start screen, the fact pictures, the department pictures, the ticket-style visit pass. Palette and fonts exactly as in A's NOTES.md (teal #0F6E68, marigold #F2A93B, terracotta #E2765A, cream #FFF7EC, peach #FDE2CC, paper #FFFDF9, ink #2B2320; Baloo 2 family for display and Indic text, Nunito for Latin UI text).
2. **Voice presence: B's kolam, not A's sun with a face.** A kolam is the line pattern drawn at the doorstep each morning to welcome whoever arrives; here that line is Aarogya's voice. Take B's kolam construction (one continuous line looping around a dot grid; it draws itself, breathes with the mic level, blooms when Aarogya speaks, settles into a finished pattern when done) and re-colour it for A's light world: line in deep teal, dots in marigold, on a soft cream or white disc with depth so it still reads as one clear tappable object. States must differ by more than motion, because B's weakness was that "your turn" and "speaking" looked alike in a still:
   - your turn: teal line, mic icon at the centre, rings following the mic level, label in teal
   - thinking: the line partly drawn and tracing, marigold, three dots at the centre
   - Aarogya speaking: the kolam blooms outward with marigold and terracotta petals, speaker icon at the centre, label in terracotta
   - done: the completed kolam with a tick; a small version becomes the seal on the visit pass (as in B)
   Always paired with the icon and a coloured label pill, as in A.
   Tie it into the scene: the clinic illustration on the start screen has a small kolam at its doorstep.
3. **No face, no mascot.** Warmth comes from colour, illustration, type and words.
4. **Doctor screen: A's layout and warmth** (queue with department pictures and the reason line, header with Latin and native name, At a glance cards with the fact pictures, In their own words quotes with English beneath, illustrated empty states), **plus from C:** the brief text shown under the waveform with the part being spoken highlighted, a one-line REASON strip with the red-flag status, and the token shown large in the header. From B: the small line "from what the patient said" on the At a glance heading, and feedback copy that says the answer improves the next brief.
5. **From C, on the patient side:** the labelled "आपने कहा / You said" bubble for the patient's last line, and the shimmer placeholder chip while thinking.

## Fixes the mocks did not finish
- Draw the five missing department pictures in A's style: Gynaecology, Paediatrics, Psychiatry, Neurology, Pulmonology.
- Chip panel: when chips would overflow, keep the newest visible and fold the oldest into a "+n" chip (B's rule). Long Kannada and Tamil chips must not push the voice presence off screen.
- Short turns must not leave an empty band; anchor the conversation and chips so the screen looks composed from the first turn.
- Word-by-word highlighting of the spoken line (A's karaoke) only if it can be approximated robustly from the audio duration; otherwise the whole line fades in.
- Translations of static labels need a native check; keep them few and short.
- Performance: no backdrop-filter on the chip panel; drive the kolam with one requestAnimationFrame loop writing through refs, never React state; respect prefers-reduced-motion.
