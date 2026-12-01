# Parity: report-core screens (Details, Findings, Finding edit, Review)

Source of the legacy capability list: `.plan/ui-upgrade.md` (sections 3.1, 3.2, 4.3, 4.4) and the Phase 2 brief. **The legacy source (`static/js/src/*.js`, `index.html`) was not re-read for this table**, so a capability that exists only in the legacy code and in neither document is not listed here. Status: **placed** = a working control in the mock; **new** = approved improvement (G-number) or new behaviour; **dropped** = deliberately not carried, with reason; **moved** = lives on another screen.

All "placed" rows are client-side mocks over fixtures (no backend). Screens: D = Details, F = Findings, E = Finding edit (slide-over, same form as F's Edit button), R = Review.

## Report details (D)

| Legacy capability | New control | Status |
|---|---|---|
| Client name | D, Client group: "שם הלקוח" (required) | placed |
| Subscription / project IDs | D: tag input (Enter or comma adds, paste several, ID format validation) | placed |
| Cloud | D: select GCP / AWS / Azure | placed |
| Environment stages dev/test/prod/preprod | D: toggle chips | placed |
| Consultant, team, organisation | D: three text fields (organisation is empty in the fixture, so it is "missing") | placed |
| Report date (+ date picker) | D: DatePicker + "Today" button | placed |
| Scan range from / to | D: two DatePickers, range validation, "End today" button on the end date | placed |
| Overall risk | D: select (automatic from the score, or tier 1-4) | placed |
| Report version | D: text field with format validation (`2.1`) | placed |
| System version | D: read-only badge | placed |
| Footer text | D: text field with 120-character counter | placed |
| Cover note | D: textarea with counter | placed |
| Report language he / en | D: segmented control; the cover preview lays out in the report language, not the UI language | placed |
| Cover image upload | D: single-file drop zone (PNG/JPG, 5MB, paste on focus) + live preview | placed |
| Save / load / clear defaults | D toolbar: "Defaults" menu (saves cloud, consultant, team, organisation, footer, language) | placed |
| New report (confirm) | D toolbar: danger confirm that lists what is lost and what is kept | placed |
| Autosave dot | D toolbar: `SaveStatus` (saving / saved HH:MM) | placed |
| Step completeness | D: completeness card ("2 fields missing", progress, jump-to-field buttons) feeding the stepper | new |
| Live cover preview | D: schematic cover that updates while typing, as a collapsible sticky panel INSIDE the centred form group (revision 1: no longer docked to the page edge; when collapsed, a header icon button brings it back) | new |
| Field validation | D: required / format / range errors after touch | new |
| Executive summary, key topics | R (see below) | moved (approved IA) |
| AI model picker | profile menu (G10) | moved |

Limits: the cover preview is a schematic, not a PDF render; defaults live in component state only (not persisted); the cover image is never uploaded.

## Findings list (F)

| Legacy capability | New control | Status |
|---|---|---|
| List with severity, ID, title, owner, priority, state | `DataTable` rows: severity edge bar + signal glyph, mono ID pill, title (cut at its end), state badges, owner avatar, priority | placed |
| Search | Filter bar search (`/` focuses it) over ID, title, owner, description | placed |
| Severity filter | Chips with counts (counts follow the other filters) | placed |
| Category filter | Chips with counts | placed |
| Owner filter | "More filters" popover | placed |
| View: all / hidden / acknowledged / excluded | "More filters": radio group. `all` hides acknowledged (as the legacy default); `hidden` = every dismissed finding | placed |
| Loose-match filter | "More filters" checkbox + button in the memory strip | placed |
| Page size | "More filters" select (25 / 50 / 100 / all). `all` = virtualised scroll; others show `Pagination` | placed |
| Clear filters | Link in the list toolbar when any filter is active, plus "n of total" summary | placed |
| Sort | Column headers (severity, title, owner, priority) | placed |
| Group by severity | Switch in the list toolbar; group headers "n of total" | new (Command) |
| Batch select | Row checkboxes, Shift range, `X`, Ctrl+A | placed |
| Bulk bar | Appears only with a selection: field edit menu (severity, priority, category, owner), dismiss menu, AI enrich, delete, clear | placed |
| "What-if" risk | Bulk bar line "risk after excluding these N: A -> B" (selector `riskScore`) | new (Command) |
| AI enrich selected / all | Bulk bar button; list menu "AI-enrich all"; progress strip, undo toast, results marked "AI draft" | placed |
| Detect duplicates | List menu: side-by-side dialog, similarity badge, differing rows highlighted, Keep A / Keep B / Skip | placed (detector is a fixture, `DUPLICATE_PAIRS`) |
| Delete selected | List menu + bulk bar, danger confirm, undo toast | placed |
| Delete all | List menu, danger confirm with typed word | placed |
| Unmatched-memory warning | Slim warning strip: count, "show only these", link to Governance > Memory, dismissible | placed |
| Empty report | Designed empty state: severity summary (zeros), "Import from Wiz", "Add finding" | placed |
| Loading / error | Skeleton of the whole screen; error banner with retry (`StateGate`) | placed |
| Import from Wiz entry | List menu item (navigates to the import screen) | placed |
| Preview of the report | Collapsible `PreviewRail`: cover facts, risk, severity totals, Golden 5, outline, page estimate (folds below 1600px, see notes) | new |

## Finding detail (F)

| Legacy capability | New control | Status |
|---|---|---|
| Header: severity, ID, category, title | Header badges + 20px bold title (`dir=auto`) | placed |
| Metadata (owner, priority, status, first seen) | Metadata strip (+ affected resources) | placed |
| Tabs: description, impact | Tabs, reading text 16px / 1.75 | placed |
| Technical details + Reference link | Key/value list, Reference as a named clickable link | placed |
| Recommendations | Checklist with progress "n of m done" (local state) | placed |
| Standards | Standards tab | placed |
| Evidence tab (rendered nothing in legacy, B6) | Real gallery: thumbnails, captions, lightbox with prev/next and arrow keys, add (drop / browse / Ctrl+V), remove | placed |
| Notes | Notes tab: list with author and time, add (Ctrl+Enter), delete | placed |
| Exception tab | Kind badge, reason, edit reason with AI wording, restore, decision history | placed |
| "More info" tab (legacy "מידע נוסף") | not carried: B6 could not show it holds data (plan 4.3: keep only if it holds data) | dropped |
| Edit | Primary "Edit" opens the shared slide-over; `E` | placed |
| Exclude / acknowledge / temporary | Split button (default exclude) + menu; `D` opens the menu; reason dialog with AI wording; temporary shows the carry-forward banner; restore for dismissed findings | placed |
| Exception reason + AI improver | Reason dialog and Exception tab: working / suggestion / accept / discard | placed |
| Add filter rule | "Filter rule" button: dialog prefilled (title / category / title+path / title+resource / title+namespace), operator, match count preview, duplicate-rule warning, then asks whether to delete this finding too | placed |
| Duplicate finding | Detail menu: opens the slide-over in add mode prefilled (new ID) | placed |
| Copy | Icon button (clipboard) + toast | placed |
| AI improve | Icon button: rewrites description and impact, marks "AI draft", undo toast | placed |
| Loose-match banner | Banner with confirm / reject | placed |
| Acknowledged / temporary banners | Info banners (the temporary one names the next report) | placed |
| Previous / next | Arrow buttons with position "n of total", `J` / `K` | placed |
| Expand detail | "Expand to full width" toggle: list hidden, detail fills the workspace (not the browser fullscreen API) | placed (interpretation) |
| Keyboard hints | Footer strip with keycaps | placed |
| Shortcuts J/K/E/D (E/D leaked to other tabs, B5) | J/K/X (grid), E, D, `/`: active only on the Findings workspace, never while typing, never under an open dialog; layout-independent (`event.code`) | placed |

## Add / edit finding (E)

| Legacy capability | New control | Status |
|---|---|---|
| Add / edit as a different tab | Slide-over over the list (640px), focus returns to the finding after save | placed |
| Template picker (smart templates, org templates) | Menu grouped by category + org templates with a star; "template applied" banner with Undo | placed (built-in templates are fixtures in `ext-report-core.ts`; no secret/config fill logic) |
| Auto ID by category | Read-only ID, regenerated when the category changes (add mode) | placed |
| Title, severity, category, owner | Fields; owner is a combobox of known owners | placed |
| Priority default from severity | Auto with lock hint; manual change locks it, "back to automatic" link; custom value | placed |
| Description / impact / recommendations | Textareas, each with AI wording (working / accept / discard) | placed |
| Technical lines | Line editor: add, remove, reorder, Reference pinned last with name + URL | placed |
| Standards / policies | Chip input | placed |
| Evidence upload / paste | Drop zone (drop, browse, Ctrl+V) + existing thumbnails with remove | placed |
| Exception checkbox + reason | One bordered section: checkbox, kind, reason with AI wording; collapsed unless checked (fixes the orphaned checkbox) | placed |
| Validation | Inline errors, summary banner with links, focus on the first invalid field | new |
| Unsaved changes | Confirm on close (Escape, X, Cancel, outside click) | new |
| Save | Footer Save / Cancel, `Ctrl+Enter`, toast | placed |
| Owner free text | combobox lists known owners only (no "create owner") | dropped (kit `Combobox` gap) |

## Review (R)

| Legacy capability | New control | Status |
|---|---|---|
| Executive summary | Editor + AI generate (3 progress steps), regenerate, accept / discard, approve checkbox, AI-model note | placed (moved from Details) |
| Key topics | Editable cards (add, reorder, delete) + AI suggestion chips | placed (moved from Details) |
| Golden 5 | Top-8 candidate list: pin, reorder, exclude, auto numbering 1-5, live mini-preview | placed |
| Severity sort | Switch | placed |
| Report language | Segmented control | placed |
| Regression chapter option | Switch | placed |
| Unmatched memory warnings | Checklist row with link to Governance > Memory | placed |
| Excluded / acknowledged / temporary counts | Checklist info row with counts | placed |
| Duplicates detected | Checklist row linking to Findings | placed |
| Drafts | Checklist row, cleared when the summary is approved | placed |
| Pre-publish checklist | Card with progress; non-blocking warnings; every row derived from fixtures | new |
| Baseline version | Select of published versions (+ "no comparison") | new (G4) |
| Zombies (returned findings) | Table: ID, title, severity, last open, closed in | new (G4) |
| AI trend paragraph | Card with ready / loading / fail states, retry, disabled with an explanation across major versions | new (G4); `?trend=fail|loading` forces a state for demos |
| Risk breakdown "why is it 55" | Card: weights 4/3/2/1/0, per-severity contribution bars, exceptions score 0, tier gauge and bands | new (G7) |
| Continue | "Continue to Export" primary in the page header | placed |

## Could not place / open

- Cover preview, page estimate and outline are schematic, not a PDF render.
- Findings fixtures hold 60 findings (49 visible by default), not the 97 of the brief.
- "Expand to fullscreen" is implemented as a full-width detail mode, not the browser Fullscreen API.
- Owner and tag fields cannot create new values with the current kit (`Combobox` is select-only).
- Legacy-only details outside the two planning documents (see the note at the top) were not verified.
