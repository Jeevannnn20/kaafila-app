# The Great Rewiring — Design System

A working design system for entries to The Ken's Case Competition 2026 ("The Great Rewiring"), distilled from the competition's landing page (the-ken.com/case-competition-2026, captured 10 September 2026). It covers two surfaces: the mobile app you prototype and the slides you present.

Everything in this document is lifted verbatim from the page's stylesheets. Nothing has been rounded.

**Files in this folder**

| File | Use |
|---|---|
| `DESIGN-SYSTEM.md` | This guide. Upload it (with `tokens.css`, `fonts/` and `assets/`) when you create a design system in Claude Design, or paste sections into its brand fields. |
| `tokens.css` | Every colour, type, space, line, shadow, texture and motion value as CSS custom properties. |
| `fonts/` | Reckless and Ivar Text as WOFF2 (The Ken's licensed faces, taken from the page). Archivo and Jaini Purva load from Google Fonts. |
| `assets/` | Textures and illustrations, downsampled for the web: paper, torn paper, the poster collage, the title lettering, the torn note, six opening illustrations and four vintage posters. |
| `great-rewiring-design-system.html` | The Claude Design canvas (21 artboards on four pages) as a single file. |
| `src/`, `canvas/`, `build.mjs`, `canvas.json` | Sources of the canvas. Edit `src/artboards/*.html`, run `node build.mjs`, re-seed. |

---

## 1. Five rules

1. **Paper, not pixels.** Cream grounds, a paper texture multiplied on top, torn edges and hairlines. Boxes are rare.
2. **Ink first.** Everything is `#321f1f` at 80% before it is a colour.
3. **One crimson at a time.** Crimson is the title or the action on a screen, rarely both.
4. **Tilt it slightly.** Paper things — kickers, ribbons, stamps, notes, posters, illustrations — sit 2 to 8 degrees off axis. Buttons, fields and text blocks stay level, and two tilted things never touch.
5. **Editorial voice.** Sentence case, numbers spelled out in titles, middle dots between facts.

---

## 2. Colour

### Ink (text and lines)
| Token | Value | Use |
|---|---|---|
| ink | `#321f1f` | headings, body on paper |
| ink-80 | `rgba(50,31,31,.8)` | default body copy |
| ink-72 | `rgba(50,31,31,.72)` | icons, secondary labels |
| ink-64 | `rgba(50,31,31,.64)` | soft intros, footers |
| ink-60 | `rgba(50,31,31,.6)` | italic format hints, caveats |
| ink-56 | `rgba(50,31,31,.56)` | helper text, field labels, close icons |
| ink-50 | `rgba(50,31,31,.5)` | percentages, quiet numbers |
| ink-48 | `rgba(50,31,31,.48)` | placeholders |
| ink-32 | `rgba(50,31,31,.32)` | dashed rules, heading underlines |
| ink-28 | `rgba(50,31,31,.28)` | radio and checkbox borders |
| ink-24 | `rgba(50,31,31,.24)` | 0.5px hairlines on paper |
| ink-16 | `rgba(50,31,31,.16)` | grid dividers, button borders |
| ink-12 | `rgba(50,31,31,.12)` | swatch borders, chart axis |
| ink-08 / ink-05 | `rgba(50,31,31,.08)` / `.05` | card borders / quiet wash |
| secondary-400 | `#665757` | text dividers |

### Brand
| Token | Value | Use |
|---|---|---|
| maroon | `#46030d` | hero ground, app header, title and closing slides |
| crimson | `#972933` | section titles on paper, links, the 46px form button; hover `#7e2129` |
| **crimson-deep (primary button)** | `#8f2730` | the primary button, eyebrows, badges, the hero wash. Alphas: 92% the "closes" ribbon · 80% count pill · 8% outline hover · 5% selected card · 3.5% card hover |
| crimson-bright | `#b52531` | section headings inside details, nav-button borders |
| crimson-cta | `#b5002c` | reader call-to-action; hover `#8f0023` |
| crimson-updates | `#82242b` | "Competition updates" title |
| crimson-phase | `#9d0026` | phase numbers |
| rose | `rgba(180,74,74,.9)` | date ribbons |
| ken-red | `#ff3333` | The Ken's masthead red: kicker tags and site chrome only, never a button in your work |
| ken-red-wash / tint / paper | `#eee7e7` / `#fad0d0` / `#fdf6f7` | kicker ground / asterisk bullets / selected option ground |

### Paper (surfaces)
| Token | Value | Use |
|---|---|---|
| paper | `#f9efd9` | section ground, modals, sticky tab bar, content slides |
| paper-light | `#fff8e8` | text on dark, confirm dialogs |
| paper-lighter | `#fffbf2` | updates sheet, cream copy on crimson |
| paper-warm | `#f5e0c6` | titles on crimson |
| paper-sun | `#f2d49d` | call-to-action band |
| paper-gold | `#efd39b` | survey details panel |
| paper-butter | `#ffeb9a` | bonus box |
| paper-grey | `#f7f2f2` | The Ken's site body |
| white / paper-white | `#ffffff` / `#fffefe` | fields; the brightest text on maroon |
| field-border | `#dee2e6` | input borders |
| paper-stamp | `rgba(249,239,217,.94)` | stamp badge ground |
| paper-light alphas | 85 · 80 · 70 · 60 · 40 · 30 · 16 · 8% | ledes, copy, labels, small print, hairlines, footer rules, button hairlines and countdown grounds on maroon or crimson |

### Bands (whole sections only, never buttons)
| Token | Value | Use |
|---|---|---|
| ochre | `#a26028` | judging band ground; survey title on gold |
| sand / sand-dark / sand-light | `#d4c8ad` / `#dcd3c0` / `#ded8cc` | survey band base / group headers / pill text |
| sky / sky-deep | `#d2e5e9` / `rgba(177,204,213,.9)` | partners band / spotlight box |
| teal | `#60b9bd` | the hero button; hover `#4ba1a5` |
| plum | `#4e2b61` (wash at 13%) | notice banner |
| olive / olive-text | `#a3b74e` / `#838b61` | live dot / phase dates |
| success | `#2e7d32` | copied, confirmed; hover `#266a2a` |

### Charts
Categorical order, fixed: 1 `#4f40bb` violet · 2 `#cf8d24` ochre · 3 `#e35ea3` pink · hollow `rgba(50,31,31,.4)`. Validated colourblind-safe on cream (adjacent ΔE ≥ 15); ochre and pink fall below 3:1 contrast on cream, so always give them direct labels. For a single series use crimson `#972933` for the one that matters and `rgba(50,31,31,.24)` for context. Never a value ramp on nominal categories; never two y-axes.

### Pairings that ship
maroon + paper-light (title slides, splash) · crimson + paper-warm (section slides, the case band) · ochre + paper-light (judging) · paper + ink (content) · sky + ink-80 (partners, spotlight).

---

## 3. Typography

| Role | Family | Notes |
|---|---|---|
| Display | **Reckless** (Bold 700, Medium 500, italics) | titles; The Ken's licensed face, embedded. Free stand-in: Instrument Serif |
| Serif | **Ivar Text** (400–700, italics) | the first sentence of a detail, italic ribbon labels, footnotes. Stand-in: Source Serif 4 |
| Sans | **Archivo** (300–700, italics; Google Fonts) | everything that has to be read fast |
| Accent | **Jaini Purva** (Google Fonts) | four places only: prize line, updates title, competition subtitle, the app's name in its header |
| Typewriter | American Typewriter, Courier New | only inside torn-paper notes |

### Ramp (desktop → mobile)
| Style | Spec |
|---|---|
| Display XL | Reckless Bold 52 / 1.04, −0.5px → 34 |
| Display LG | Reckless Medium 40 / 1.1 → 26 |
| Display MD | Reckless Bold 28 / 36, −0.56px → 20 / 26, −0.4px |
| Section heading | Reckless Bold 24 / 30, −0.24px, capitalize, 1px ink-32 underline 16px below, in crimson-bright |
| Lede | Reckless Medium 24 / 1.25 → 19 |
| Serif intro | Ivar Text Medium 26 / 1.23 → 19 |
| Serif italic | Ivar Text Italic 500 17 (ribbons) · Italic 400 13 / 1.4 (footnotes) |
| Body large | Archivo 18 / 24, 0.02em, ink-80 → 15 / 22 |
| Body · small · caption | 16 / 22 ink · 15 / 22 · 14 / 19, 0.02em |
| Label · helper | 14 / 22 500 ink-56 · 12 / 16 ink-56 |
| Eyebrow | 12 / 18 600 uppercase 0.02em (crimson or crimson-deep) |
| Kicker | 10 / 14 600 uppercase 0.3px, on `#eee7e7`, rotate −2.5° |
| Badge | 10 / 14 700 uppercase 0.06em, rotate −8° |
| Button | 15.4 / 20.5 600 0.31px · small 14 / 20 600 0.28px · never uppercase |
| Accent | Jaini Purva 22 / 24 uppercase (prize) · 20 / 24 500 (updates) · 18 / 24 600 (subtitle; 12 / 16 on phones) |
| Typewriter | 12 / 1.4, 0.01em, ink-80 |

Slides (1920 × 1080): titles Reckless Bold 64–128 / 1.04; ledes Ivar 32–36 / 1.23; body Archivo 24 / 36; eyebrows 18–20 / 24–28 uppercase; footers 16 / 24. Stat figures are Archivo 600, proportional numerals, never the display face.

---

## 4. Space, shape, lines, elevation, texture, motion

- **Space:** 4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64. Bands pad 40/20/44 on phones, 46/32/52 on tablets, 50/40/60 on desktop; content stops at 1302px. Paragraphs and list items sit 24px apart; cards pad 24 / 16–32 / 32.
- **Shape:** 2px fields, option cards and chips · 2.5px buttons · 4px ribbons, images, modals, tooltips · 6px desktop panel · 10px sheet shoulders · pill badges.
- **Lines:** grid 1px ink-16 · hairline 0.5px ink-16/24 · dashed 1px ink-80 (modal divider) · rule 1.5px dashed ink-32 with 6px diamond ends · underline 1px ink-32 · black 1px (modal header/footer, photo frames) · active tab 3px ink.
- **Elevation:** lift `0 8px 18px rgba(0,0,0,.22)` with translateY(−2px) (`.28` under the teal button on maroon) · photo `0 16px 34px rgba(18,5,7,.42)` · sheet `0 −6px 20px rgba(50,31,31,.22)` · float `0 2px 12px rgba(0,0,0,.18)` · posters `drop-shadow(0 12px 22px rgba(18,5,7,.5))`.
- **Texture:** paper-texture multiplied at 0.4 on cream bands (0.8 on the sheet, 1.0 on maroon); fractal noise at alpha 0.2 on crimson and 0.12 on ochre; the torn sheet multiplied at 0.4, sized 150% × 130%; the poster collage under a crimson radial wash on maroon. One texture per band, never two.
- **Motion:** rise 0.6s ease (opacity 0→1, 12px up) staggered 0.12/0.22/0.28/0.34/0.4s · drift 4s alternate ±5px · hover lift 0.2s · posters scale 1.04 over 0.45s cubic-bezier(.22,.61,.36,1) · panels fold with grid-template-rows 0fr→1fr over 0.65s cubic-bezier(.65,0,.35,1) · everything respects prefers-reduced-motion.
- **Tilt:** kicker −2.5° · ribbon −2° / 1.5° · stamp −8° · icon 5° · poster 6.73°.

---

## 5. Components

- **Primary button** `#8f2730`, white, 12.8px 19.2px, radius 2.5, 1.3px ink-16 border, 15.4/20.5 600 0.31px; hover lift; disabled opacity .5. **Outline**: same, border `#8f2730`, ink text, hover ground rgba(143,39,48,.08). **Form button** `#972933`, 46px tall, 14/20 0.28px, radius 2, full width to 320. **Reader CTA** `#b5002c`, 14px 34px, radius 4, 16 600. **Teal** `#60b9bd`, 8px 10px, min-width 174, 12/16 600, radius 2 (on maroon). **Text link** crimson 14 600 with an 18.75 × 11 arrow that slides 4px on hover.
- **Fields** white, 46px, 1px `#dee2e6`, radius 2, 10px 15px, 14/20 0.28px; floating label 10/14 ink-56 at top 4px; error border `#972933` with a 12/16 500 crimson message. **Long answer**: label above (14/22 500 ink-56), 112px min, 12px 14px padding, 16/22, helper 12/16. **Option card**: 12px 14px, 1px ink-16, radius 2, white; checked → border `#972933`, ground `#fdf6f7`, 18px radio filled crimson with a 3px white inset. **Checkbox** 18px radius 3, white tick. **Stage progress** 32px circles, active `#972933`, 2px track ink-16.
- **Tags:** kicker · spotlight tag (crimson-deep, paper-light text, hangs at −14/−6 over a box) · ribbons (rose −2° / crimson 92% 1.5°; Ivar italic 17 over Archivo 600 13 in paper) · stamp pill (1.5px crimson-deep border, paper at 94%, −8°) · count pill (crimson-deep at 80%, 3px 9px, 12px `#ded8cc`) · live dot (8px olive with a 2s pulse ring) · group band (sand-dark, 12px 20px, 12/16 700 uppercase 0.24px ink-72) · tooltip (ink, radius 4, 5px 8px, 11px 500 white) · notice banner (plum wash, 5px plum edge, square corners).
- **Cards:** opening card = hairline grid cell (24px padding, number 16/28, 150 × 100 image slot with a tilted illustration, title 16/22, share italic 14/22 ink-50; selected ground rgba(143,39,48,.05) with the number in crimson-deep). Chosen opening (127px image, label 14/18 700 uppercase, Reckless Medium 40, copy 20/1.4, two actions). Criterion (number 16 500 crimson-deep, title 22/26 500, format italic 14/22 ink-60, dashed rule, copy 16/22). Spotlight box (sky-deep, 30px, tag, 1px ink-50 divider). Torn note (square, 5% 6% 8% padding, typewriter 12/1.4, tag row 11px, one small tilt). Bonus box (butter, 44/56 padding, 56px left offset, 88px star at −44). CTA band (paper-sun, 55/20, centred). Partner column (label, 38px logo row, 16/24 ink-80). Photo frame (1px black, photo shadow, drifts).
- **Navigation:** section tabs (cream, 14/20 500 ink-72; active 600 ink with a 3px rule; 7px pulsing new-dot) · modal header and footer (cream, 1px black rules, 20/40 padding, nav buttons with 40px thumbs and `#b52531` borders, counter 14/18 uppercase with the number in crimson-deep) · app header (maroon, 60px plus 47px above for the real status bar, Jaini Purva 18, 44px targets) · phone detail header (cream, 1px black rule, back · counter · close) · bottom sheet (paper-lighter, 10px shoulders, sheet shadow, paper at 0.8) · sticky action footer (cream, 1px black rule, full-width primary) · countdown (46px units, paper-light at 8%, 18/22 700 tabular, 9/12 labels) · tab bar (extension: cream, 0.5px hairline, 20px stroke icons, 12/16, active crimson).
- **Lists:** disc lists (20px indent, 18/24 ink-80, 24px apart) · asterisk lists (15px `#fad0d0` asterisk, 30px indent) · timeline (group band, 6px square bullets ink-72, date 16/24 600 uppercase, 0.5px hairlines) · six-step cells (number, dashed rule, one sentence) · dividers (dashed, rule with diamonds, dotted at 5px pitch, 64 × 1 text divider, 1 × 25 inline).

Icons are stroke-drawn at 16/18/20px, 1.5px strokes, round caps; never emoji.

---

## 6. Templates

**Phone (390 × 844):** Splash (maroon, collage and wash, title lettering, teal button) · Home (maroon header, cream grid of jobs, agent-updates sheet, tab bar) · Agent run (detail header with step counter, tilted icon, dashed divider, Ivar intro, torn-note evidence, next-moves timeline, sticky actions) · Grant access (stage progress, question head, option cards, ₹ amount field, checkbox, form button). No status bar or keyboard is drawn. Headers reserve 47px above for the real status bar and footers and tab bars 34px below for the home indicator; every tap target is at least 44px tall.

**Slides (1920 × 1080):** 01 Title (maroon, collage right, kicker, Reckless 120 name, Ivar 36 lede, team line, ribbon, competition lockup) · 02 Section (crimson with noise, giant number at 18%, Reckless 128 title, poster at the left edge) · 03 Content (cream, Reckless 76 title in crimson, Ivar lede + Archivo body, headed list) · 04 Evidence (three overlapping torn notes, photo frame with caption) · 05 Six steps (3 × 2 cells; the answer-03 format) · 06 Data (three stat tiles in Archivo 600, a thin bar chart with one crimson bar and grey context, values only where they matter) · 07 Close (maroon, the ask in Reckless 104, ribbon, contacts, lockup). Every cream slide carries the same footer: hairline, "Team · Opening · The Great Rewiring 2026", page number with the number in crimson-deep.

---

## 7. Voice

Second person, direct, editorial. Sentence case everywhere except eyebrows, kickers, labels and dates. Numbers are words in titles ("Sixteen openings") and numerals in facts ("₹20 lakh", "10 September · 11.59PM IST"). Middle dots separate facts; em dashes are welcome mid-sentence, as the site uses them. The site's modal counter says "Space 01 of 16"; in your materials say "Opening" throughout. Buttons are verbs ("Start submission", "Confirm opening", "Take the survey"). Quotes carry an age band and a city, never a name. Square brackets mark facts still to be filled: [Agent name], [team], [institution], [sample].

---

## 8. Don'ts

No gradients except the hero wash and fade · no rounded boxes with a coloured left edge (the plum notice banner is the one exception, square-cornered) · no emoji · no uppercase buttons · no tilted buttons, fields or text, and no two tilted things touching · no two textures on one band · no ken-red buttons · no value ramps on categories · no display face on a stat figure · no drawn status bar.

## 9. Sources and licences

Design lifted from the competition landing page's stylesheets (inline page CSS, `case-build-competition-landing.css`, `common.css`, `campus-signup-flow.css`, `case-competition-2026-survey.css`). Reckless (Displaay) and Ivar Text (Letters from Sweden) are The Ken's licensed faces; the files here came from the page and are for matching the competition's look in your entry. If you need free equivalents, tokens.css names Instrument Serif and Source Serif 4. The illustrations and posters are the competition's own artwork; the Great Rewiring lettering is the competition's mark. The Ken's logo and the partner logos are deliberately not included.
