# Direction: CALM WORKBENCH (light-first)

**Idea.** A quiet, document-like workbench. The detail pane is "paper" (`--bg-surface`) on a warm-grey page; the list sits on the page tone. Hierarchy comes from type size, whitespace and hairlines, not boxes or colour.
One accent (deep teal) marks only interactive/current things: current step, links, primary button, active tab. Severity is always tint + edge bar + text label + dot, never colour alone.
Reading text is 16px / 1.75 Hebrew; UI text is 15px; nothing below 12.5px (mono pills) / 13.5px (meta).
Dark mode is a token override in `[data-theme="dark"]` only (`findings-alt.html` has identical markup).
Files: `calm.css` (all tokens + components, single source), `build.py` (assembles the 5 HTML files from shared markup helpers; run `python build.py`). PNGs: overview, findings, edit, edit-full (1600x1450 to show the whole slide-over), findings-alt (dark), findings-en (LTR).

## Key tokens (full documented block at top of calm.css)
- Light: base `#F5F3EE`, surface `#FDFCFA`, raised `#FFFFFF`, sidebar `#ECE8E0`; text `#28251F` (13.8:1), muted `#5A5449` (6.8:1), subtle `#686255` (5.5:1); accent `#0E6A70` (6.2:1 on surface), accent-tint `#E1EFEE`; input border `#948D80` (3.3:1).
- Severity solid/tint/text: critical `#B42318/#FBEBE8/#9A1C12`, high `#C2570C/#FDEEDD/#8A3C05`, medium `#B07F0A/#FBF1D6/#735200`, low `#4A7BA3/#E6EFF6/#2C5879`, info `#7B8087/#ECEDEF/#4B5058`; chip text >= 6.3:1 on tint. Tiers 1-4: green `#2A6A3C`, orange `#A64B08`, red `#B42318`, crimson `#8E1B3A` (badges mix 12% into the surface).
- Dark: base `#1A1814`, surface `#211F1B`, accent `#6EC6CB`; all text/chip pairs checked >= 5:1.
- Radii 3/5/8/12/16/pill; shadows 0-3 are direction-neutral (no x-offset); spacing 4-48 on a 4px base; type 12.5/13.5/15/16/18/22/27/34/48; Heebo + JetBrains Mono.
- Ratios were computed with a script for text/muted/subtle/accent/status/severity/tier pairs in both themes; all >= 4.5:1.

## Three strongest decisions
1. **Master-detail where the detail is the page.** 700px+ reading column, 16/1.75 type, a tidy key/value list, and a single quiet metadata strip instead of a form-like grid.
2. **One filter bar, one slim bulk bar.** Search + two chip rows + "More filters"; the bulk bar replaces the list header row only when rows are selected (no layout jump, no second toolbar).
3. **Stepper as navigation.** Four real links with state (done / current / upcoming), a sub-label that carries information (count, "3 to check") and prev/next shortcuts; not a progress bar.
English titles are LTR runs hugging the inline-start edge with the ellipsis at the end of the sentence (fixes the current app, which clips the start).

## Weaknesses and risks (honest)
- **Lower density.** Two-line rows (~63px) show 11 rows on a 1000px screen; a 300-finding report means more scrolling than a table. A compact-density toggle would be needed.
- **Weak at-a-glance severity.** Calm tints and 3px bars are deliberately quiet; scanning for "all the criticals" relies on the chip filter and the text label.
- **Active-row state is subtle**, especially in dark (raised surface + accent edge only).
- **List/detail order.** The list sits at inline-start (right in Hebrew, adjacent to the sidebar) like the current app; the brief said "left list", which is only true in LTR.
- Warm greys and a single teal accent can feel plain/"enterprise-quiet"; little brand character.
- Overview is the least differentiated screen (KPI card + three-up card + table); the calm approach gives it little visual drama.
- Data notes: two finding titles were lengthened to demonstrate truncation; the list shows "11 of 97" with report-wide chip counts; charts stay LTR (time runs left to right) in both languages.
