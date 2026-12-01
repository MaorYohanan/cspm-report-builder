# Current report as ONE flow (revision 2, 2026-12-01)

Code: `_layouts/ReportLayout` + `ReportCard`; `kit/layout/StepHeader` + `ReportRail`; `_lib/{reportStore,readiness,useReportReadiness,useReportSummary}`.
Why: the user said the four steps (Details, Findings, Review, Export) were each good but did not feel like one flow. Diagnosis: no shared frame, the report was not a visible thread, readiness was told four different ways, the step name appeared three times, and each step had a different structure and width.

## Frame (Details, Findings, Review, Export, Wiz import)
1. Topbar: breadcrumb + step menu + draft badge, no page title (one `h1` per page, in the step header).
2. Slim tab strip (44px); markers read the readiness model.
3. StepHeader: eyebrow "Step n of 4" (+ chip with the previous step's status, a link back), `h1`, goal line, the step's actions at the inline-end. 77px on Details/Review/Export. Findings uses the dense variant: the toolbar is the header actions, 49px, goal on the title line (hidden under ~1088px header width); filter chips are a separate line only while a filter is on. Wiz import: eyebrow "Step 2 of 4 · Findings".
4. Body row: content column + report card. One `wide` container (max 1440, px-8). Findings master-detail is a card on the same canvas; panes scroll inside.
5. Sticky Back/Next bar. 120ms fade/slide of the content column (none under reduced motion); scroll restored per step.

## Report card (complementary landmark "Report card", 320px open / 56px strip)
Order: identity (cover thumb, client, product + version, status) -> risk (score, tier, delta vs newest published, severity bar and counts) -> readiness (open items first, passed checks folded, jump links) -> step-specific section.
Step sections: Details = live cover; Findings = Golden 5 + PDF outline; Review = chapter statuses; Export = page strip + pages/size estimate.
Defaults: open on Details, Review, Export; collapsed on Findings and Wiz import. Choice stored per step in `cspm2_rail_<step>`. The strip shows an expand button, score + tier bar and the open-item count.

## Readiness (`readiness.ts`, pure)
Items: step, severity (blocker | warning | info | ok), label key, weight, target (route + element id). Step status: done / current / attention(count) / todo.
Blockers (stop "Save as version"): no findings, no summary. Warnings: missing details fields, loose matches, duplicates, summary not approved, no topics, stale memory, temporary exceptions, no baseline.
Readers: tab strip, step menu, Back/Next hint, Overview continue card, report card, Export blockers.

## Store (`reportStore.ts`, zustand, sessionStorage `cspm2_report_flow`, `resetReportStore()`)
Findings mirrors dismissed/restored/deleted findings + loose and duplicate counts; Details mirrors completeness + form draft; Review mirrors summary text, approval, topics, baseline. Card and readiness derive from it. Test: excluding a finding changes the score 55 -> 51 in the card, on Review and on Export without a reload.

## Open decisions
- The step-specific section sits below the fold at 900px viewport height (the card scrolls inside): show only the first 3 warnings, or make the sections collapsible.
- Tab-strip numbers are weighted (Findings "7 pending" = 4 loose matches + 3 duplicate pairs); the collapsed rail strip counts open items (5). Align them or explain them.
- Findings added during a mock session are counted but not restored after leaving Findings and coming back.
- On Findings the goal line is hidden below ~1088px of header width (gone at 1280).
- Heading order: card headings on report steps are `h2`.
