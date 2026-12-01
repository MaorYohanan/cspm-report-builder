# Navigation map (mock phase, written 2026-11-30)
**This structure is the real product's navigation.** The router will gain real auth and real data later; the sitemap, the
landmarks, the section tabs, the breadcrumbs and the palette stay. `/mock/...` URLs stay during the mock phase.
Code: `src/screens/registry.ts` (pages; a new screen shows up in the palette by itself), `src/screens/_layouts/nav.ts` (sidebar,
section and product tabs, breadcrumb trail, related links).

## Sitemap
```
Overview ............................ /mock/overview/dashboard
Current report (step strip) ......... landing: the step you were on (default Findings)
  1 Details ......................... /mock/report/details
  2 Findings ........................ /mock/report/findings
      Add / edit finding (slide-over) /mock/report/findings/edit?mode=add|edit
      Import from Wiz (side page) ... /mock/report/wiz-import
  3 Review .......................... /mock/report/review
  4 Export .......................... /mock/report/export
Products ............................ landing: Registry
  Registry .......................... /mock/products/registry
  Product page (5 tabs, ?product=) .. versions | compare | memory | scans | settings
Governance (3 tabs) ................. landing: Exceptions | Filter rules | Memory
Library ............................. /mock/library/files
Admin (admin role only, 4 tabs) ..... landing: Users | Templates | Audit log | Backup and restore
Auth (no shell) ..................... /mock/auth/login, /mock/auth/access-denied
Anything else ....................... "Page not found" inside the shell (catch-all)
```

## Which element leads where
| Element | Leads to |
|---|---|
| Sidebar (6 items, `nav` "Main navigation"; Admin hidden unless role=admin, pinned at the bottom) | each area's landing page; Current report resumes the last step |
| Section tabs (`SectionTabs`, `nav` "Governance / Admin / Product sections", `aria-current="page"`) | the sibling pages of the area; product tabs keep `?product=` |
| Report step strip (`nav` "Report steps", `aria-current="step"`) | Details, Findings, Review, Export; slim one-row tab strip (44px) under the topbar, every tab a full-height link with a status marker; Export is "not started", never locked; topbar "Export PDF" is a link to Export |
| Step menu (breadcrumb, last segment of the four step pages) | the same four steps with their status as a single-choice menu (current step checked); on the Wiz import and add/edit side pages the breadcrumb stays plain links |
| Back / Next bar (`nav` "Step navigation", sticky at the bottom of every report page) | Back: previous step; primary Next: next step with the destination status ("Next: Review (2 warnings)"); Details has no Back; Export's primary is "Save as product version" (scrolls to that card); Wiz import: only "Back to findings"; Findings hosts its J/K/E/D/X keycaps in the middle (collapse to a "?" button below 960px of bar width) |
| Alt+1..Alt+4 | Details / Findings / Review / Export from anywhere (not while typing, not under a dialog or menu, not on the sign-in pages); listed in the shortcuts help and as "Go to step n: ..." palette items |
| Breadcrumb (topbar) | Area > Page with links; side pages go through their parent (Current report > Findings > Import from Wiz); product pages: Products > product > page. Overview and Library have none (the title is the whole path) |
| Command palette (Ctrl+K, or the topbar field) | every page, grouped "Pages: <area>" (admin pages only for admins), then actions, products, findings. "Add a finding" opens the slide-over route in add mode |
| Go-to keys (G then O / R / P) | Overview / Current report / Products |
| Related links (header, `RELATED` in nav.ts) | Details, Review, Filter rules -> Import from Wiz (write roles only); Product Memory <-> Governance Memory (`?product=`) |
| Overview | Continue card -> the next step; step mini-stepper -> every step; KPI cards -> Findings (plain: Findings does not read `?severity=` yet, flag `FINDINGS_READS_SEVERITY` in `_lib/findingsLink.ts`); scans table product -> its Versions tab; "All products" -> Registry; activity feed -> the entity (import, scan, export, exception) |
| Registry | product name (card and row) -> product Versions tab; product switcher on every product page |
| Exceptions | finding id -> Findings; product -> product page |
| Export | "history" -> Library |
| Profile menu | Sign out -> Login; **demo only** (dev builds, or `VITE_DEMO_TOOLS=true`): "View as: admin/editor/viewer", "Screens index" (`/_screens`) |
| Login | Google button -> Overview; "Trouble signing in" -> Access denied; Access denied -> back to the report / Overview |
### Current report: the report chrome (revision 1, 2026-11-30)
One step model (`useReportSteps`, `src/screens/_layouts/useReportSteps.ts`) feeds the strip, the step menu, the Back/Next bar, the
shortcuts and the Overview "continue" card, so their labels, states and notes ("4 pending", "2 warnings", "Not started") never differ.
`ReportLayout` renders the three pieces; screens only pass `current`, their header actions, their step-specific rail sections and content.
**Revision 2 (2026-12-01): one flow.** The step model is now a view of the readiness model (`_lib/readiness.ts`, fed by the mock
`reportStore`), the topbar no longer shows a page title on report steps (breadcrumb + step menu + draft badge only), every step
(and the Wiz import side page) starts with the shared `StepHeader` (eyebrow "Step n of 4", the page's only `h1`, a goal line,
actions at the inline-end) and has the persistent "Report card" rail (`complementary`, 320px, collapsible, state per step). See
`.plan/ui-upgrade/report-flow.md`.
**Width rule:** the four steps and the Wiz import page share the `wide` container (`max-w-[1440px]`, `px-8`); strip, header,
content, rail and bottom bar use the same container so their outer edges are identical at 1280, 1440 and 1600. Findings is no longer
an exception: its master-detail is a card inside the same container (`fill`: panes scroll inside, the page does not).
The bar is in flow at the end of the page column and sticky (`bottom-0`), so content never hides under it; `main` has
`scroll-pb-24` so focus lands above it. Findings fills the column (`h-full`): list and detail panes size to the space between
the strip and the bar, with no second scrollbar.

Rules: navigation is a **link** (`AppLink`, `LinkButton`), not a `<button onClick={navigate}>`; programmatic navigation is
only for redirects after an action. `?state`, `?role`, `?lang`, `?theme`, `?density` ride along every link
(`keepParams`, `<AppLink>`, `useKeepParams()`) and every `navigate()` (`keepParamsRouter` wraps the router; same-page search
updates are left alone). Page params (`product`, `finding`, `mode`) are not kept. A non-admin on an admin address gets the
Access-denied card inside the shell, without the Admin tabs or the area crumb.

## Shortest click path from Overview (route-crawl test, `src/screens/navigation.test.tsx`)
A link is 1 click; the palette and the profile menu are 2 (open + choose). Output of the crawl, 23 of 23 reachable, max 3:
```
overview             0  (start)
report-details       1  Overview continue card: Details
report-findings      1  sidebar: Current report
report-finding-edit  2  Ctrl+K: Add a finding
report-wiz-import    1  Overview activity feed: Imported 60 findings from Wiz
report-review        1  Overview continue card: Review
report-export        1  Overview continue card: Export
products-registry    1  sidebar: Products
product-versions     1  Overview scans table: product name
product-compare      2  scans table > Product sections: Compare
product-memory       2  scans table > Product sections: Memory
product-scans        1  Overview activity feed: Started a scan
product-settings     2  scans table > Product sections: Settings
gov-exceptions       1  sidebar: Governance
gov-filter-rules     2  sidebar: Governance > Governance sections: Filter rules
gov-memory           2  sidebar: Governance > Governance sections: Memory
library              1  sidebar: Library
admin-users          1  sidebar: Admin
admin-templates      2  sidebar: Admin > Admin sections: Templates
admin-audit          2  sidebar: Admin > Admin sections: Audit log
admin-backup         2  sidebar: Admin > Admin sections: Backup and restore
login                2  profile menu: Sign out
access-denied        3  profile menu: Sign out > "Trouble signing in? Request access"
```
The same test crawls `?role=viewer` (links keep the role, nothing leads to Admin); others cover role gating, param
preservation, the catch-all, `aria-current`, breadcrumbs, palette, hotkeys. Browser walk: `phase2/revision1/navigation/nav-walk.mjs`.

## Gaps owned by others
Findings: no `?severity=` / `?edit=` handling (the slide-over opens through `/findings/edit`). Governance Memory: ignores `?product=`.
