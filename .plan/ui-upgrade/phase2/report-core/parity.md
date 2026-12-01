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

## 2026-12-01 corrections (mock-correction pass, area W1: report workspace)

Source: `parity-audit/A-report-workspace.md` and `decisions-2026-12-01.md`. Mock data only, no network; nothing here touches the PDF builder, the golden test or the legacy app.

### Corrected to the legacy behaviour
- **Priority (A2, A9).** The stored value is the legacy Hebrew tier (`src/lib/priority.ts`); `P1..P4` / `FU` are display codes only; the "למעקב" tier is kept. The form, the bulk bar and the list use the shared model. A severity change follows the default through `followSeverityChange` in the form AND in the bulk bar (never overwrites a manual or custom priority).
- **Validation (A3).** Only id + title block a save (`src/lib/findingRules.ts`). Reason of a dismissal is a hint, a temporary exception has no reason and no reason field. A reference URL that is not http(s) is a hint, a technical line without a label is allowed. Imported and memory-restored findings (empty description, empty reason) round-trip through the form.
- **Kind switching and the temp guard (A12).** A dismissed finding offers "Restore to active" (same button again = off) plus a "change type" menu that switches exclude / acknowledge / temporary in place and keeps the reason. `temporary` is blocked for an acknowledged finding in the detail menu, the form radio and the bulk bar (skipped with a count). `_wasTempActioned` (A13) is its own reminder banner on an ACTIVE finding, distinct from the "currently temporary" banner; a new dismissal clears it.
- **Product Memory feedback (A1, A56, A74, A75, A81), mock level.** Delete, exclude, acknowledge, temporary, un-dismiss (also reject-loose), duplicate merge and saving the form with an exception change say what Product Memory did, using the write table of `phase3-wiring-spec.md` section 2: "saved (N entries, one per subscription)", "not saved: no product selected", "not saved: no source subscription" (manual findings), "not saved: a filter rule already keeps it out" (the delete that follows Add filter rule), "removed (same-rule entries are cleared too)", "merged with X". Nothing is persisted; the copy never claims an exact removal count. Temporary failure + rollback copy exists (`?memory=fail` in the mock). Mock-only switches: `?product=none`, `?snapshot=none`, `?memory=fail`, `?dups=large|error|warn`. **Phase 3 note:** the toast "Undo" restores the report list only; wiring must also reverse the memory write (DELETE) or drop the Undo for memory-writing actions.
- **IDs (A8).** Changing the category rewrites the id prefix: in the form (edit mode takes the next free number of the new category, putting the category back restores the original id) and in the bulk bar (every selected finding gets the new prefix with the next free numbers, nothing else is renumbered). The session mirror finds a re-prefixed finding again through its original id (`SlimFinding.from`, `seedWorkFindings`).
- **Owner free text (A6)** in the form (creatable combobox: the typed text is the first option) and in the bulk bar ("Other..." prompt). **Cloud (A17):** Multi-Cloud and Other added, an unknown stored value is kept. **Version and subscription ids (A25):** free text (legacy `1.0-draft`), only whitespace/comma in an id and a line break in the version are rejected.
- **Duplicates (A11, A56, A100).** "Detect duplicates" is disabled with its reason unless there is a product, a saved snapshot and at least 2 findings; large-product confirmation with the categories over the limit, loading, error with retry, warnings box, and the note that unsaved edits are invisible (the check reads the SAVED snapshot).
- **Text (A14, A15, A16, A21, A22, A26).** Description, impact, recommendations and non-Reference technical lines render bare URLs and `[text](url)` as named links (`_parts/linkify.tsx`, port of linkify.js; references still live only in the technical details). `_parts/technicalLines.ts` is the lossless line <-> row conversion (label-less lines, duplicate labels, colons in values, Reference last) for the wiring phase. Evidence is images only (PNG/JPEG; the hint says they are resized to fit 800 x 500 before saving, which the real pipeline must do; fixture evidence that used to be log/config files is now a screenshot). Copy finding carries id, title, severity, category, description, impact and recommendations. The list default is the report order (no sort); id and category sort live in the View menu (Sort by + descending). Temporary rows are dimmed like the other dismissed ones.
- **Export options, one source (A18, C1).** Language, severity sort, Golden 5 and the regression chapter are `useExportOptions()` only. Details no longer has a language control (it shows the value with a link to Export; the language is no longer part of "save as defaults"). Review shows a read-only summary of the four options with a link to Export. **Golden 5 (C5, decision 4):** automatic and read-only, exactly the builder rule (no active exception, severity weight only, report order, top 5); pin / reorder / exclude controls and the "top 8 candidates" are gone. **Key topics (C11):** one textarea, one topic per line (what the builder prints); suggestions append a line. The executive summary has no length limit and no counter (legacy had none). Acknowledged findings never appear in the Golden 5 or the page estimate.
- **AI (A5).** Every AI action (improve wording on description / impact / recommendations / exception reason, enrich, summary, key-topic suggestions) is gated by `useAiSettings`: disabled with the "not configured" hint when `aiEnabled` is false, 501 copy if a call still reaches it, the model shown is the chosen one. Enrichment is per finding with progress and Cancel, skips findings already summarised (first recommendation starts with the robot mark) or holding only the generic fallback, adds the marked summary as the first recommendation, and says so when nothing is left to do. The model picker itself is W4's (profile menu).

### Deliberately dropped (with the reason)
- **Renumbering ids after a delete (A8, F:1020-1069).** Not built. Ids are referenced by the duplicate pairs, the regression (zombie) table, Product Memory, the PDF table of contents and anchors, and by the session mirror, so silently renumbering the rest of the report after one delete rewrites identifiers the user has already seen and quoted. The category change keeps ids unique without touching any other finding. Revisit in Phase 3 together with the real snapshot (legacy only renumbered when a gap appeared, and offered no choice).
- **A "remember" switch on the delete confirm.** Legacy had none for a plain delete; its only "do not remember" case is the delete that follows Add filter rule, which is implemented (no memory entry, "a rule keeps it out" copy). The delete confirm states the memory behaviour in text instead.
- **Click-the-ID-to-edit (A88).** Stays dropped: the id is generated and follows the category; manual ids would break the uniqueness the prefix rewrite relies on.

### Deferred to Phase 3 (spec, not built here)
- Smart-template fill port (A10), autosave / restore / unsaved guard (A22-A28), snapshot normalisation and the `_` fields on `WorkFinding` (A32), the `cspm_has_exported` step (A30), PDF order following the list sort (A116), duplicate semantics of the "Duplicate" action (A100: legacy clones exception, evidence and notes and inserts after the original; the mock still opens the form prefilled and prepends).
- Technical-details conversion (`technicalLines.ts`) is tested but not yet used by a screen: the mock stores rows, the wiring phase converts at the API boundary.

### parity.md claims corrected
- "View `all` hides acknowledged (as the legacy default)": wrong, legacy shows every finding (acknowledged rows dimmed). The new list keeps acknowledged findings behind the `acknowledged` view on purpose (acknowledged = hidden from the report); this is a documented difference, not parity.
- "AI model picker moved to the profile menu": the picker is built by W4 in this pass; the report screens only read the setting.
- "Golden 5 pin, reorder, exclude placed": removed (builder takes no input).
- "Autosave dot" is still a 700 ms timer in the mock; real persistence is the Phase 3 spec.
