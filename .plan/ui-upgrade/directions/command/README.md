# Direction: COMMAND CENTER (dark-first, dense, keyboard-first)

**Idea.** A triage console for people who handle hundreds of findings: dark cool-neutral surfaces, one violet accent,
severity as the only loud colour. 36px rows, tabular mono numerals, deltas and sparklines on every KPI, keycaps on every action.
Ctrl+K is the front door (pages, findings, actions in one list); J/K/E/D/T/X work on the list; a bottom bar teaches them.
Structure is 1px lines, not boxes; hierarchy comes from weight and one accent, not from colour variety.

**Files.** `command.css` (single token + component source, `data-theme="dark|light"`), `_build.py` (generates the static HTML, no JS),
`_contrast.py` (WCAG check of token pairs, both themes: 0 failures), screens: overview, findings, edit, command, findings-alt (light), findings-en (LTR).

**Key tokens (dark / light).** bg-base `#0a0d13`/`#eceff4`, surface `#10141c`/`#fff`, raised `#171c27`/`#f6f7fa`, border `#222938`/`#dde1ea`;
text `#dfe4ec`/`#252c3c`, muted `#a1abbc`/`#566177` (8.0:1 / 6.2:1 on surface), subtle `#8993a6`/`#5a6479` (>=4.8:1);
accent `#8f7fff`/`#5a45e6`; severity solid crit `#ff5c7a`, high `#ff8f3f`, med `#f0c230`, low `#4fa8ff`, info `#8d98ab` (each with tint/text/border);
tiers green/orange/red/magenta; radii 2/4/6/8/12; spacing 4-base; type 12/13/14/16/20/26/34 (Heebo + JetBrains Mono); row 36, control 32/26, sidebar 232, list pane 664.

**Strongest decisions.**
1. Severity is never colour-only: coloured edge bar + 4-step signal glyph + text chip in detail, and a group header with "n of total".
2. One filter bar, bulk bar only on selection, with a what-if line ("excluding these 2: risk 47 -> 42"): data that justifies the action.
3. Tokens-only theming: light mode is the same HTML with `data-theme="light"`; RTL/LTR is only `dir` (logical properties everywhere, no left/right).

**Weaknesses / risks (honest).**
- Density is the product. 13px Hebrew in mono-adjacent UI is readable but tiring over a long day; "easy on the eye" is the weakest goal here.
- Dark-first means the PDF/report preview (white paper) will clash with the chrome; the light mode must be a first-class citizen, not a toggle afterthought.
- Keyboard-first value is invisible in screenshots and needs real implementation (focus management, a palette index, conflict-free single-letter keys in inputs).
- Two search fields (topbar palette, list filter) could confuse; needs clear copy. The split-button dismiss menu and bulk bar overflow at narrow list widths (English labels were shortened to fit).
- With only 11 findings per screen of mock data, list/foot whitespace (~80px) is partly an artefact; real data scrolls.
- Charts are hand-built SVG: the RTL time axis is mirrored (oldest on the right), which some users may expect un-mirrored.
- Keycap hint chips add visual weight on every button; they should be user-hideable.
