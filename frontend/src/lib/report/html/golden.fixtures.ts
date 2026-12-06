/**
 * Loader and helpers shared by the `golden*.test.ts` files (NOT a test file itself). The oracle was captured from the REAL legacy page by
 * `frontend/scripts/gen-report-html-golden.mjs`; see `__fixtures__/README.md`. Nothing here may touch the fixtures.
 *
 * Time zone: `calcDueDate` is local-time dependent (`new Date(y, m, d)` + `setDate`) and the oracle was captured in Asia/Jerusalem. Day arithmetic is
 * calendar based in every zone without a midnight DST jump, but the zone is pinned anyway (at module load, before any test creates a Date).
 */
process.env.TZ = 'Asia/Jerusalem';

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildReportHtml } from './build';
import { toReportInput, type FindingsSortState, type ReportSnapshotLike } from './input';

const FIXTURE_DIR = resolve(process.cwd(), 'src/lib/report/html/__fixtures__');
const readJson = <T>(name: string): T => JSON.parse(readFileSync(resolve(FIXTURE_DIR, name), 'utf8')) as T;

export interface VariantSpec {
  isDraft: boolean;
  severitySort: boolean;
  sort: FindingsSortState | null;
}
export interface CorpusSnapshot extends ReportSnapshotLike {
  status?: unknown;
  formDraft?: unknown;
}
export interface CorpusCase {
  id: string;
  desc: string;
  tags: string[];
  variants: VariantSpec[];
  buttons: { sortModes: boolean[]; formDraft?: boolean } | null;
  hashOnly?: boolean;
  snapshot: CorpusSnapshot;
}
export interface Corpus {
  defaultCoverDataUrl: string;
  cases: CorpusCase[];
  versionScenarios: VersionScenario[];
}
export interface CorpusBig {
  cases: CorpusCase[];
}

export interface VersionScenario {
  id: string;
  desc: string;
  productId: string;
  ver: string;
  severitySort: boolean;
  versions: Array<{ version: string; status: string }> | 'fail';
  snapshots: Record<string, CorpusSnapshot & { riskScore?: unknown }>;
  trend: { mode: 'ok'; text: string } | { mode: 'http'; status: number } | { mode: 'abort' };
}

export type GoldenVariant = { html: string } | { sha256: string; length: number };

export interface GoldenButtonRequest {
  disabled: boolean;
  requests?: number;
  downloadFilename?: string;
  cspm_has_exported?: string | null;
  request?: {
    method: string;
    path: string;
    query: string;
    contentType: string;
    bodySha256: string;
    bodyLength: number;
    htmlEqualsPlainBuilder?: boolean;
    htmlSameAsPdf?: boolean;
    bodyKeys: string[];
    body: { html: string | { sha256: string; length: number }; meta?: Record<string, unknown>; findings?: unknown[] };
  };
}
export interface GoldenReportCapture {
  reportHtmlDownload: { loadedVersionStatus: string | null; htmlSha256: string | null; htmlLength: number | null; equalsBuilder: boolean; disabled?: boolean };
  preview: { htmlSha256: string | null; htmlLength: number | null; equalsBuilder: boolean };
}
export interface GoldenRequests {
  desc: string;
  golden5: {
    pickedIds: string[];
    pickedTitles: string[];
    chapterPresent: boolean;
    chapterTitles: string[];
    chapterRanks: number[];
    chapterMatchesRule: boolean;
    tocEntryInjected: boolean;
    sectionIdCount: number;
    chapterBeforeFindingsSummary: boolean | null;
  } | null;
  pdf: Record<string, GoldenButtonRequest>;
  zip: Record<string, GoldenButtonRequest>;
  report: Record<string, GoldenReportCapture>;
  once: Record<string, unknown>;
}
export interface GoldenVersionPdf {
  desc: string;
  input: { productId: string; ver: string; severitySortChecked: boolean; trend: VersionScenario['trend'] };
  calls: Array<{ method: string; path: string; query: string; body?: unknown }>;
  renderPdf: { query: string; bodyKeys: string[]; meta: Record<string, unknown>; html: string };
  downloadFilename: string;
  regressionChapterPresent: boolean;
  regressionChapter: string;
  tocEntryInjected: boolean;
  golden5Injected: boolean;
  editorAfter: { findingsLength: number; reportVersionField: string; flag: string | null; aiModelValue: string | null };
  consoleWarnings: string[];
}
export interface GoldenUnit {
  escapeHtml: Array<{ in: unknown; out: string }>;
  isValidDataUrl: Array<{ in: unknown; valid: boolean; sanitized: string }>;
  linesToListHtml: Array<{ in: unknown; out: string }>;
  buildSeverityChartSvg: Array<{ in: Record<string, number>; defaultLabels: string; customLabels: string }>;
  calcDueDate: Array<{ in: [string, string]; out: string }>;
  makeFindingAnchorId: Array<{ in: unknown; out: string }>;
}
export interface Golden {
  corpusSha256: string;
  corpusBigSha256: string;
  defaultCoverDataUrl: string;
  cases: Record<string, { desc: string; tags: string[]; risk: { score: number; percent: number; label: string; level: string }; filenames: Record<string, string>; variants: Record<string, GoldenVariant> }>;
  requests: Record<string, GoldenRequests>;
  versionPdf: Record<string, GoldenVersionPdf>;
  unit: GoldenUnit;
  notes: { nondeterministic?: string[]; dialogs: unknown[]; pageErrors: unknown[]; uiLanguageCoupling: { identical: boolean } };
}

let corpusCache: Corpus | undefined;
let bigCache: CorpusBig | undefined;
let goldenCache: Golden | undefined;
export const loadCorpus = (): Corpus => (corpusCache ??= readJson<Corpus>('corpus.json'));
export const loadCorpusBig = (): CorpusBig => (bigCache ??= readJson<CorpusBig>('corpus-big.json'));
export const loadGolden = (): Golden => (goldenCache ??= readJson<Golden>('legacy-golden.json'));
export const allCases = (): CorpusCase[] => [...loadCorpus().cases, ...loadCorpusBig().cases];

/** `d<isDraft>-s<severitySort>[-fs:<col>:<dir>]` (the oracle's variant key). */
export const variantKey = (v: VariantSpec): string => `d${v.isDraft ? 1 : 0}-s${v.severitySort ? 1 : 0}${v.sort ? `-fs:${v.sort.col}:${v.sort.dir}` : ''}`;

export const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

/** The port's output for a corpus case: the real `applySnapshot` + DOM reads become `toReportInput`, then the builder. */
export function buildCaseHtml(c: CorpusCase, v: VariantSpec): string {
  const input = toReportInput(c.snapshot, { coverDefault: loadCorpus().defaultCoverDataUrl, sort: v.sort });
  return buildReportHtml(input, { isDraft: v.isDraft, severitySort: v.severitySort });
}

/** Where two strings first differ, with context: the failure message of a byte-identity assertion over a multi-megabyte string. */
export function describeDiff(actual: string, expected: string): string {
  if (actual === expected) return 'identical';
  let i = 0;
  const n = Math.min(actual.length, expected.length);
  while (i < n && actual.charCodeAt(i) === expected.charCodeAt(i)) i += 1;
  const ctx = (s: string) => JSON.stringify(s.slice(Math.max(0, i - 60), i + 120));
  return `differs at offset ${i} (actual ${actual.length} chars, expected ${expected.length} chars)\n  actual:   ${ctx(actual)}\n  expected: ${ctx(expected)}`;
}
