/**
 * The pure report-HTML library (Phase 7): the legacy PDF / report HTML builder, the Golden 5 chapter and the regression chapter, ported VERBATIM and
 * proven byte-identical against the real legacy page (`golden.test.ts`, oracle in `__fixtures__/`). No React, nothing from mocks / api / data / screens.
 */
export { escapeHtml, isValidDataUrl, linesToListHtml, sanitizeDataUrl, splitLines, stripMarkdown } from './escape';
export { buildSeverityChartSvg, calcRiskScore, type PrintedRiskScore, type SeverityCounts } from './chart';
export { calcDueDate, categoryMap, isAcknowledgedFinding, makeFindingAnchorId, severityMap } from './helpers';
export { i18n, type ReportStrings } from './i18n';
export {
  ENV_STAGE_DOM_ORDER,
  dateFieldValue,
  isDraftSnapshot,
  toReportFinding,
  toReportInput,
  type FindingsSortState,
  type ReportException,
  type ReportFinding,
  type ReportInput,
  type ReportLang,
  type ReportSnapshotLike,
  type ToReportInputOptions,
} from './input';
export { ALL_PDF_FIXES, buildReportHtml, type BuildReportHtmlOptions, type PdfFixes } from './build';
export { GOLDEN5_COUNT, buildGolden5Html, golden5Cards, injectGolden5, selectGolden5, type Golden5Card, type Golden5Source } from './golden5';
export {
  buildRegressionChapterHtml,
  buildRegressionTrendBody,
  buildVersionPdfHtml,
  injectRegression,
  isMinorVersion,
  pickPriorVersion,
  planVersionPdf,
  systemVersionOf,
  versionZombies,
  type StoredVersionLike,
  type VersionPdfArgs,
  type VersionPdfPlan,
  type VersionPdfResult,
  type VersionRow,
  type ZombieRow,
} from './regression';
