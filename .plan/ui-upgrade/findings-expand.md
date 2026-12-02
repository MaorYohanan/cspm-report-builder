# Findings workspace: taller "Expand" with a choice of what grows (user request 2026-12-02)

Status: ✅ done 2026-12-02 (also hides the step strip; details: memory/roadmap-status.md). Was: pending, to be done BEFORE Phase 4. Branch: `feature/ui-upgrade` (sub-branch optional). First action of that session: set this task to `🔄 in progress` in `memory/roadmap-status.md`.

## The request (user, 2026-12-02, after reviewing Phase 3)
> "full size of the findings section in the current report ... there is an expand but it's not enough. I want the expand to be bigger in the height so it will hide the filters and the banner above. Another thing: I want to choose whether to increase the finding details only (right side of the table) or the whole table, so I can see the findings list and the specific finding (both sides of the table)."

## Interpretation (confirm with the user only if something below is unclear)
Two expand modes on the Current report > Findings step, chosen by the user:

| Mode | What grows | What the user sees |
|---|---|---|
| **Expand details only** | the detail pane | list hidden, detail fills the whole width AND the full height (today's "focus mode", but taller) |
| **Expand whole workspace** | list + detail together | both sides stay visible, side by side, at the full height |

In BOTH modes the extra height comes from hiding what sits above the workspace: the toolbar with the filters and the banner/header area above it (StepHeader eyebrow, title, goal line, actions, hint banners such as the memory-match banner). The app shell (sidebar, topbar) and the sticky Back/Next bar are NOT mentioned by the user: keep them unless the user asks otherwise. One clear way back (the same control, `Esc`), state restored when leaving.

## What exists today (read these first)
- New UI: `focusMode` in `frontend/src/screens/report/_parts/FindingsWorkspace.tsx` (state ~line 156, toggle ~line 410, render branch ~line 640) and the toggle button in `_parts/DetailPane.tsx` (~line 139, `scr.report-findings.detail.expand|collapse`). It hides the list and widens the detail, but does not use more height: the header, filters and banners stay.
- Page chrome above the workspace: `src/screens/report/Findings.tsx`, `_parts/FindingsToolbar.tsx`, `_parts/FindingsHints.tsx`, the shared `StepHeader` (`src/screens/_layouts/*`), `PageLayout` `above`/`strip` slots.
- Legacy: `static/js/src/findings.js:467-490` (`#btn-detail-expand`, browser Fullscreen API on the detail pane) and `ui.js:539` (toast container re-parenting for fullscreen). The Phase 2 parity note deliberately reimplemented it as an in-app "full-width detail mode, not the browser Fullscreen API" (`phase2/report-core/parity.md` rows ~88 and ~136). The user now says that is not enough, and asks for height, so stay in-app (no browser Fullscreen API: it would also hide dialogs, drawers and toasts portalled to `body`).

## Acceptance criteria
1. A control on the Findings workspace offers the two modes (e.g. a split button or a small menu: "Expand details" / "Expand workspace", plus "Restore" when expanded). Obvious, labelled, he + en, keyboard reachable, `aria-pressed`/state announced.
2. In both modes the filters toolbar and the banner/header area above the workspace are hidden and the workspace uses the freed height (no document scroll: `node scripts/check-doc-overflow.mjs` style check still passes; internal list/detail panes scroll on their own).
3. "Whole workspace" shows list + detail side by side at full height with the selected finding in the detail; "Details only" hides the list.
4. Filters and active search keep working logically while hidden (the filtered list and selection survive expand/restore); if filters are active, show a small indicator on the expanded view so a hidden filter is never a surprise (e.g. "3 filters active", click = restore).
5. Keyboard: `Esc` restores; a shortcut to toggle (document it in the shortcuts dialog); existing J/K/E/D finding shortcuts keep working in expanded mode.
6. The chosen mode is remembered per user (localStorage key `cspm2_findings_expand`, plus the last used mode), and restored layout does not jump.
7. RTL (Hebrew: the detail pane sits on the visual left of the list) and LTR both correct; works at 1280 and 1440 wide, and short viewports (900 px high).
8. Dialogs, drawers (edit form), toasts and the command palette still work in both expanded modes.
9. Tests: unit/RTL tests for mode state, persistence, Esc, hidden filters indicator; a real-browser check (Edge, he + en, both modes, 1440x900 and 1280x720) and the document-overflow check. Screenshots only to a temp folder if they show real data (mocks are synthetic: committing them is fine).

## Out of scope
Browser Fullscreen API; changing the list or detail content; the report workspace wiring to the API (Phase 5); any PDF/export change (the PDF generator stays untouched).

## Starting prompt for the new session
"Implement `.plan/ui-upgrade/findings-expand.md`: a taller Expand on the Current report > Findings step with two modes (details only / whole workspace), both hiding the filters and the banner above. Read that file, then `.plan/ui-upgrade/HANDOFF.md`, then the files it lists. Do it on `feature/ui-upgrade`, set the status to in-progress first, verify in a real browser (he + en, 1440x900 and 1280x720), commit locally, never push. Phase 4 starts only after I approve this."
