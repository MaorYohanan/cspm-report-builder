# Direction: REPORT STUDIO

**Idea.** The product makes a PDF, so the UI behaves like a studio for it. A horizontal 4-step stepper (פרטים, ממצאים, סקירה, ייצוא) is the hero of every report page, with per-step state and a "2/4 ready" counter. The Findings step carries a live report-preview rail (cover facts, severity totals, Golden 5, outline with page estimate). Light mode is a warm paper canvas with white panes and deep-ink chrome; dark is the same structure via tokens. One disciplined accent (deep indigo); the warm secondary is gold and is decorative only (sidebar indicator, hero rule, paper top edge).

Files: `studio.css` (tokens + components, single source), `build.py` (generates the six static HTML files; run `python build.py`), `overview|findings|edit|export|findings-alt|findings-en .html/.png`, `findings-1280.png` (rail folded).

**Key tokens (light / dark)**
- Surfaces: `--bg-base #F3F1EB / #0B1120`, `--bg-surface #FFFFFF / #131B2F`, `--bg-inverse #101D3B / #1B2750`, sidebar `#101D3B / #080D1A`
- Text: `--text #16213A`, `--text-muted #4B5772`, `--text-subtle #5A6580`, `--text-heading #0B1530` (dark: `#E6EAF4 / #AAB4CC / #96A2BE / #FFFFFF`)
- Accent `#2C3C9E` (dark `#939FFF`), tint `#E6E8F7`, focus ring `#3D4FD1`, gold `#D9A441`
- Severity solid: critical `#B42318`, high `#D4580B`, medium `#C48A07`, low `#2F7F58`, info `#6B7A92` (each with -tint/-text/-border)
- Tiers: `#2F7F58, #C2640A, #B42318, #7A1230`. Radii 3/6/8/12/18/pill. Spacing 4px base. Type 12-48px, Heebo 400-800, JetBrains Mono for IDs.
- Contrast computed from the token block (script checks 126 pairs across both themes): all text pairs >= 4.5:1 (lowest text pair 4.96, lowest severity chip 7+), graphical pairs >= 3:1.

**Three strongest decisions**
1. Stepper as a progress rail: 4px colour-coded underline per step (ink done, indigo current, amber attention, grey pending) plus the sub-state line ("2 שדות חסרים"). State is readable at a glance and every step is a link.
2. Dimmed rows are dimmed without opacity (muted text, lighter edge bar, tinted background), so contrast stays >= 4.5:1; severity is never colour-only (chip text + edge bar).
3. English titles sit in flex-start LTR-isolated spans, so they align to the start edge in both RTL and LTR and truncate at their end; no physical left/right anywhere.

**Weaknesses / risks (honest)**
- The preview rail costs 320px. At 1600 it works; below 1440 it folds to a 56px strip, so the "report is always visible" promise only holds on wide screens. Rail content is a schematic mini-cover, not a real render (a real one needs a backend render).
- Filter bar is full-width above the rail to fit severity + category chips; at <1440 the category chips are hidden (moved to "עוד מסננים", not drawn).
- Detail tabs are drawn as scroll-spy anchors over one long pane (all sections visible), which changes today's tab-switch behaviour.
- The 4-step header takes about 90px of vertical space on every report page; the list shows 11 rows only because it is exactly that tall.
- Trend chart keeps time left-to-right inside RTL (convention choice, untested with users). Overview uses data.js counts (97) while the list shows 11 of 97, sorted by severity (critical count 6 vs 2 shown: sample data mismatch).
- Not drawn: open Dismiss menu, popovers, empty/loading/error states, profile menu contents, rail collapsed at 1600, dark overview/export/edit (tokens exist, only Findings was rendered dark).
- Paper cover is an illustration; it does not replace the PDF template (not touched).
