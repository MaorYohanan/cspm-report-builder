# Legacy oracles (frozen)

`findings.legacy.js.txt` and `export.legacy.js.txt` are the last versions of the old `static/js/src/findings.js` and `export.js`
(UI upgrade, Phase 8 cutover; the old UI itself is gone, tag `ui-p8-pre-delete` still contains all of it).

They are read as TEXT (`?raw`) by the parity tests of the verbatim ports (`lib/report/csv*.test.ts`, `fileName.test.ts`) so that
the CSV writer/reader and the file-name rules are proven equal to what the old UI did. Never edit them, never import them as code
(the `.txt` extension keeps ESLint, tsc and Vite from treating them as source).

Also frozen here (read as text by the parity tests `lib/models.test.ts`, `lib/wiz/excludeRules.test.ts`, `lib/wiz/extract.test.ts`,
`lib/report/templates/templates.test.ts`): `index.legacy.html.txt`, `audit-log.legacy.js.txt`, `exclude_rules.legacy.js.txt`,
`pipeline.legacy.js.txt`, `wizi.legacy.js.txt`.
