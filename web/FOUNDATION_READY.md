# Aarogya design system

Live reference page: `/design` (every picture, kolam state and primitive). Source: `web/src/ui/`.

## Tokens (tailwind.config.js)
- Neutrals: `cream` `cream-2` `peach` `paper` `sand`, `line` (`-soft`, `-dash`), text `ink` / `ink-2` / `ink-3` (all at least 4.5:1
  on every background they sit on, including the deepest peach of the world; measured).
- Hues, one meaning each: `teal` (your turn, primary; `-deep -mid -light -soft -wash`), `mari` (thinking, in clinic; `-ink` for text, `-light -soft -wash`),
  `coral` (Aarogya speaking, "you"; `-ink -light -soft -wash`), `sky` (history, reports, online; `-ink -soft`), `leaf` (done/taken; `-ink -soft`),
  `red` (emergency/urgent only; `-deep -soft -line`), `plum` (the "second opinion" tag only; `-ink -soft`).
- Type: `text-hero say say-2 say-3 say-4 title heading lead body body-sm label caption micro` (each has its line height). Fonts: `font-ui` (default) and `font-display`.
- Radii `rounded-sm/md/lg/xl/2xl` = 10/16/22/28/34px. Shadows `shadow-1` (chip), `shadow-2` (panel), `shadow-3` (card), `shadow-lift`, `shadow-ring`, `shadow-teal`, `shadow-red`. Warm brown shadows only.
- Motion: `duration-fast/base/slow/text/calm`, `ease-standard/out/in-out/spring`; classes `anim-fade anim-rise anim-pop anim-calm anim-float anim-dot shimmer`. All respect reduced motion.
- CSS classes: `world` (cream-to-peach background with shapes + grain, put on a screen root), `world-alarm` (emergency wash), `card`, `card-soft`, `glass-pill`, `tear` (ticket notch mask), `recede` (fade-out top mask),
  `field` (text input), `ui-latin` (on a Latin-UI screen root, e.g. the doctor's desk: buttons in Nunito), `fade-top` (a scrolling column's top edge).
- Screens (Tailwind variants): `tall` (min-height 980: portrait tablet kiosk), `land` (min-width 960 and wider than 6:5: tablet or laptop held wide, two columns),
  `short` (max-height 699: small phone), `tiny` (max-height 559: 200% zoom on a laptop; the patient screen flows and scrolls as a page).

## Pictures (`import { ... } from '../ui/index.js'` or `'../ui/pictures.jsx'`)
- `<FactPicture kind="since" size={34} />` all 14 SPEC-10 kinds.
- `<DeptPicture department="Neurology" size={50} />` all 11 departments (aliases like "Pediatrics" ok); `<DeptTile department size={62} />` = picture on a warm tile.
- `<StoryPicture n={1|2|3} />` (+ `STORY_BG[n]`), `<NextPicture kind="wait|listens|called|video" />`, `<JourneyPicture step={1|2|3} />`, `<StatusPicture status="taken|missed|side_effect|worse" />`.
- `<DoctorAvatar gender="m|f" />`, `<ClinicScene />`, `<AmbulancePicture />`, `<ClipboardPicture />`, `<SentPicture />`, `<MedicinePicture />`, `<CheckinPicture />`, `<BrandMark />`.
- `<Glyph name="mic" size={22} />` currentColor UI icons: mic micOff dots speaker check pencil shield talk clinic video phone person play pause bell refresh ear keyboard send close arrow back volumeOff calendar pill menu alert heart.
  Draw a new glyph in the same style if one is missing (there is no icon library).
- Use an empty state picture rather than a bare sentence wherever a column can be empty (A's doctor mock did this).

## Kolam (`import { Kolam, KolamLabel } from '../ui/index.js'`)
`<Kolam state levelRef size onTap label variant still disc />`
- `state`: idle | listening | confirming | thinking | speaking | done | paused. `levelRef`: a ref whose `.current` (0..1) is read every frame (mic or playback level).
- `size` px (default 176). `variant="seal"`: small static finished kolam (visit pass seal; fine as a doctor-side ornament at 40-96px).
- `onTap` makes it a button (48px+ target). `still` forces one static frame. One rAF loop through refs; reduced motion = static frame.
- `<KolamLabel state="speaking" lang="hi" sub="Tap to talk">text</KolamLabel>`: the coloured pill that always goes under it.

## Primitives (`../ui/primitives.jsx`)
- `<Button variant="primary|secondary|change|quiet|danger" size="lg|md|sm" icon="check">` (62/54/48px tall).
- `<Card tone="paper|soft|white">`, `<Chip tone="neutral|teal|mari|coral|sky|leaf|red|redSolid|plum|white" icon size="sm|md" title>` small tags
  (an icon-only chip carries its words in `title` and a `sr-only` span).
- `<FactChip kind text lang isNew ghost shimmer />` patient chip. `<FactCard kind label text lang wide negative />` doctor at-a-glance card
  (default English label from `FACT_LABELS_EN`; `wide` spans 2 columns in a `grid-cols-2`; long facts wrap in full; a wholly negative
  fact, `isNegativeFact(text)`, is set quieter).
- `<QuoteCard text lang english />` the patient's own words with English beneath.
- `<TokenBadge token size="sm|md|lg" tone="teal|white|red" />`, `<LanguageBadge language="kn-IN" size="md|sm" />` (endonym, never a picker),
  `<ModeBadge mode="online|in_clinic" text />`, `<SectionLabel as="h3" icon aside="from what the patient said">At a glance</SectionLabel>`.

## Voice
- `lib/useVoiceLoop.js`: the hands-free conversation (patient intake and follow-up). The microphone is open only while it is listening.
- `lib/useSpeaker.js`: the one read-aloud player (doctor brief and earlier briefs): server voice, else the browser's voice, with the
  sentence being spoken; `splitSentences`, `estimateSeconds`.

## Font rules
- Self-hosted via @fontsource-variable (imported in `main.jsx`): Nunito (Latin UI) + Baloo 2 / Tamma 2 / Thambi 2 / Tammudu 2 / Da 2 (Devanagari, Kannada, Tamil, Telugu, Bengali).
- Put `lang="hi|kn|ta|te|bn|en"` on any element holding patient-language text (use `prefix(language)` from `lib/i18n.js`). CSS then puts that
  script's Baloo sibling first, so line boxes stay even. Inside a `font-display` element, `[lang]` children stay display.
- Always use a token text size (explicit line height). Indic lines get 1.45-1.6. Keep Baloo at weight 600 or below for long lines; 700 for headings/buttons; 800 only for tokens and the emergency title.
- Doctor-side Latin UI: `font-ui`; patient names in native script: `font-display` + `lang`.

## Fixtures and mock data
- `/?preview=<state>` draws any patient state from fixtures (`patient/preview.jsx`; loaded only with that parameter), e.g. `speaking-long`,
  `kn`, `ta`, `confirm`, `pass-kn`, `pass-ml` (a language without labels), `emergency-ta`, `offline`, `ended`. Add `&still` for screenshots.
- `VITE_MOCK=1 npm run dev`: the whole app on an in-browser mock API (left out of normal builds).
