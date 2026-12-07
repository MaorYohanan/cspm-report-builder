/**
 * The regression chapter and the version-PDF HTML assembly: a VERBATIM port of static/js/src/products.js:21-84 (`_isMinorVersion`,
 * `_buildRegressionChapterHtml`) and :733-897 (`_exportVersionAsPdf`: the prior-version choice, the zombie detection, the two injections).
 *
 * This file is PURE: nothing is fetched here. The legacy flow interleaved fetches with the assembly; the caller (Phase 7 package F) now does the
 * fetching and hands the results in:
 *
 *   1. `fetchVersion(productId, ver)`                       -> `stored`
 *   2. `planVersionPdf(stored, ver, versions)`              -> `{systemVersion, minor, priorVersion}` (versions = `fetchVersions`, or null when that call failed)
 *   3. `fetchVersion(productId, priorVersion)`              -> `prior`            (only when `priorVersion` is not null)
 *   4. `versionZombies(stored, prior)`; when there are some: `buildRegressionTrendBody(...)` -> POST /api/generate-regression-trend -> `trendText`
 *      ('' when the call failed, answered an error or an empty text: the chapter then has the table only)
 *   5. `buildVersionPdfHtml({...})`                          -> the HTML to POST to /api/render-pdf?productId&ver
 *
 * Deliberate difference (decision D4): the legacy flow wrote the stored version INTO THE EDITOR (`applySnapshot`), overrode the version field and read the
 * form back; `buildVersionPdfHtml` renders straight from the stored version (`toReportInput` reproduces what the form would have held, proven by the
 * oracle) and never touches the working report. The editor being replaced is the only legacy side effect not reproduced; it is not part of the HTML.
 * Not reproduced either: the `findingsSortState` coupling (the legacy read whatever sort the editor table had; pass `sort` to emulate it, default list order).
 *
 * Quirks kept on purpose: the chapter is Hebrew in English reports; the "golden5 present" test of the injection looks for a class string the Golden 5
 * chapter never has (it is `section-intro golden5-chapter`), so it is always false and the chapter always goes before the findings-summary section.
 */
import { detectZombies, toTrendFinding } from '@legacy/regression-utils.js';
import { buildReportHtml, type PdfFixes } from './build';
import { toReportInput, type FindingsSortState, type ReportSnapshotLike } from './input';

/**
 * Return true when the version string represents a minor version
 * (e.g. "1.1", "2.3") rather than a major version ("1.0", "2.0").
 */
export function isMinorVersion(versionStr: string | null | undefined): boolean {
  const match = /^(\d+)\.(\d+)$/.exec((versionStr || '').trim());
  if (!match) return false;
  return parseInt(match[2] as string, 10) > 0;
}

/** A finding the chapter lists (`detectZombies` output: the current finding plus `prevStatus`). */
export interface ZombieRow {
  title?: unknown;
  severity?: unknown;
  prevStatus?: unknown;
}

function esc(s: unknown): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Build the regression chapter HTML block. Returns '' when zombies is empty/falsy: the caller must skip injection and the AI call.
 * `trendText`: the AI-generated trend paragraph (may be empty).
 */
export function buildRegressionChapterHtml(trendText: string, zombies: readonly ZombieRow[] | null | undefined): string {
  if (!zombies || !zombies.length) return '';

  const SEV_LABEL: Record<string, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Info' };

  const rows = zombies.map(function (z) {
    const sev = ((z.severity as string) || 'low').toLowerCase();
    const sevLabel = SEV_LABEL[sev] || sev;
    return '<tr>' +
      '<td>' + esc(z.title) + '</td>' +
      '<td><span class="sev-badge sev-' + esc(sev) + '">' + esc(sevLabel) + '</span></td>' +
      '<td>' + esc(z.prevStatus || '') + '</td>' +
      '</tr>';
  }).join('\n');

  const zombieTableHtml =
    '<table class="regression-table">\n' +
    '  <thead><tr><th>כותרת ממצא</th><th>חומרה</th><th>מצב קודם</th></tr></thead>\n' +
    '  <tbody>\n' + rows + '\n  </tbody>\n' +
    '</table>';

  const trendParaHtml = trendText
    ? '<p class="trend-paragraph">' + esc(trendText) + '</p>'
    : '';

  return '<section class="page-section regression-chapter" id="regression-trend">\n' +
    '  <h1>ניתוח מגמות והשוואה לדוח קודם</h1>\n' +
    '  <h2>ממצאי Zombie (חזרו לאחר שנסגרו או הוחרגו)</h2>\n' +
    zombieTableHtml + '\n' +
    trendParaHtml + '\n' +
    '</section>';
}

/**
 * Inject the chapter before the findings-summary section (or before golden5 if present) and its TOC entry after the exec-summary TOC entry.
 * Replacer functions, never replacement strings: a `$` in a finding title must not be read as a back-reference.
 */
export function injectRegression(html: string, regHtml: string): string {
  if (regHtml) {
    const golden5Present = html.indexOf('class="page-section golden5-chapter"') !== -1;
    if (golden5Present) {
      html = html.replace(
        /(<section\s[^>]*class="[^"]*golden5-chapter[^"]*")/,
        function (_, p1: string) { return regHtml + '\n\n' + p1; }
      );
    } else {
      html = html.replace(
        /(<\/section>)(\s*)(<section\s[^>]*>\s*<h1\s+id="findings-summary")/,
        function (_, p1: string, p2: string, p3: string) { return p1 + p2 + regHtml + '\n\n' + p3; }
      );
    }

    // Inject TOC entry for #regression-trend after the exec-summary TOC entry.
    html = html.replace(
      /(<a href="#exec-summary">[^<]*<\/a><\/span>\s*<\/li>)(\s*<li[^>]*>)/,
      function (_, p1: string, p2: string) {
        return p1 + '\n<li class="toc-item"><span><a href="#regression-trend">ניתוח מגמות</a></span></li>' + p2;
      }
    );
  }
  return html;
}

/** One row of `GET /api/products/<id>/versions`. */
export interface VersionRow {
  version?: string | null;
  status?: string | null;
}

/**
 * The highest-numbered PUBLISHED version strictly below `systemVersion` (major first, then minor), or null. Rows that are not published, have no
 * `major.minor` version, or are not below the current one are skipped.
 */
export function pickPriorVersion(allVersions: ReadonlyArray<VersionRow | null | undefined> | null | undefined, systemVersion: string): string | null {
  // Parse the current version into [major, minor] for comparison.
  const curParts = String(systemVersion).split('.');
  const curMajor = parseInt(curParts[0] as string, 10) || 0;
  const curMinor = parseInt(curParts[1] as string, 10) || 0;

  // Find the highest-numbered published version that is strictly
  // less than the current version (compare major first, then minor).
  let priorVersion: string | null = null;
  let priorKey: [number, number] | null = null;
  (allVersions || []).forEach(function (v) {
    if (!v || !v.version || v.status !== 'published') return;
    const parts = String(v.version).split('.');
    if (parts.length !== 2) return;
    const maj = parseInt(parts[0] as string, 10) || 0;
    const min = parseInt(parts[1] as string, 10) || 0;
    // Must be strictly less than current version
    if (maj > curMajor || (maj === curMajor && min >= curMinor)) return;
    if (!priorKey || maj > priorKey[0] || (maj === priorKey[0] && min > priorKey[1])) {
      priorVersion = v.version;
      priorKey = [maj, min];
    }
  });
  return priorVersion;
}

/** A stored version (`GET /api/products/<id>/versions/<v>`): the legacy snapshot plus the system `version`, the `status` and, for a published one, the `riskScore`. */
export interface StoredVersionLike extends ReportSnapshotLike {
  riskScore?: unknown;
}

/** The system-assigned version is the top-level `version` (e.g. "1.1"), NOT `meta.reportVersion`, which is the user-typed form value. */
export function systemVersionOf(stored: { version?: unknown }, ver: string): string {
  return String(stored.version || ver);
}

export interface VersionPdfPlan {
  systemVersion: string;
  /** A minor version (y > 0) gets the regression chapter; a major one skips the whole branch (the legacy flow did not even list the versions). */
  minor: boolean;
  /** The published version to compare with (fetch it), or null: major version, no versions list, or none below this one. */
  priorVersion: string | null;
}

/** What the caller must fetch next. `versions` = the product's versions list; null / undefined when it was not fetched (major) or the call failed. */
export function planVersionPdf(stored: { version?: unknown }, ver: string, versions: ReadonlyArray<VersionRow | null | undefined> | null | undefined): VersionPdfPlan {
  const systemVersion = systemVersionOf(stored, ver);
  const minor = isMinorVersion(systemVersion);
  return { systemVersion, minor, priorVersion: minor && versions ? pickPriorVersion(versions, systemVersion) : null };
}

/** The zombies of a stored version against its prior published one (`detectZombies`, imported unchanged from the legacy module). */
export function versionZombies(stored: { findings?: ReadonlyArray<object> | null }, prior: { findings?: ReadonlyArray<object> | null } | null | undefined) {
  const priorFindings = (prior && prior.findings) || [];
  const currFindings = stored.findings || [];
  return detectZombies(priorFindings, currFindings);
}

/** The body of `POST /api/generate-regression-trend` exactly as the legacy flow built it. `model` = the selected AI model ('' when none). */
export function buildRegressionTrendBody(
  stored: { findings?: ReadonlyArray<object> | null },
  prior: { riskScore?: unknown; findings?: ReadonlyArray<object> | null },
  zombies: ReadonlyArray<ZombieRow>,
  model: string,
) {
  const priorFindings = prior.findings || [];
  const currFindings = stored.findings || [];
  return {
    prev_snapshot_data: {
      riskScore: prior.riskScore || null,
      findings: priorFindings.map((f) => toTrendFinding(f)),
    },
    curr_findings: currFindings.map((f) => toTrendFinding(f)),
    zombies: zombies.map(function (z) {
      return {
        title: z.title || '',
        severity: z.severity || '',
        prevStatus: z.prevStatus || ''
      };
    }),
    model: model
  };
}

export interface VersionPdfArgs {
  /** The stored version being exported. */
  stored: StoredVersionLike;
  /** The version the user asked for (`ver` of the legacy function; the fallback of the system version). */
  ver: string;
  /** The product's versions list; null / undefined when the call failed (the regression chapter is then skipped, the PDF still goes out). */
  versions: ReadonlyArray<VersionRow | null | undefined> | null | undefined;
  /** The stored snapshot of `pickPriorVersion(versions, systemVersion)`; null when there is none or its fetch failed. */
  prior: (ReportSnapshotLike & { riskScore?: unknown }) | null | undefined;
  /** The AI trend paragraph; '' when the call failed, was refused or answered nothing (the chapter then has the table only). */
  trendText: string;
  /** The `chk-severity-sort` checkbox. */
  severitySort: boolean;
  /** The default cover data URL, null when unavailable. */
  coverDefault: string | null;
  /** Emulates the findings-table sort of the legacy editor (D11: default null = list order). */
  sort?: FindingsSortState | null;
  /** The flag-gated output changes (`PdfFixes`); absent = the legacy output (the golden tests). */
  fixes?: PdfFixes;
}

export interface VersionPdfResult {
  html: string;
  systemVersion: string;
  /** The DRAFT watermark was applied (`stored.status === 'draft'`). */
  isDraft: boolean;
  /** The regression chapter (and its TOC entry) was injected. */
  chapter: boolean;
  /** The prior version the chapter compares with, null when none was used. */
  priorVersion: string | null;
  /** Set when the regression step threw: swallowed like the legacy flow ("a regression chapter failure must never block PDF export"). */
  regressionError?: unknown;
}

/**
 * The HTML of the PDF of a stored version, assembled exactly like the legacy `_exportVersionAsPdf`: the builder with `isDraft` for a draft and the
 * severity-sort checkbox, the cover showing the SYSTEM version, NO Golden 5, then (minor versions only) the regression chapter when the prior published
 * version has zombies.
 */
export function buildVersionPdfHtml(args: VersionPdfArgs): VersionPdfResult {
  const { stored, ver, versions, prior, trendText, severitySort, coverDefault, sort, fixes } = args;
  const systemVersion = systemVersionOf(stored, ver);
  const isDraft = stored.status === 'draft';

  // The override of the version field BEFORE the builder reads it, so the cover page shows the system version.
  let html = buildReportHtml(
    toReportInput(stored, { coverDefault, sort: sort ?? null, versionOverride: systemVersion }),
    { isDraft, severitySort, fixes },
  );

  const result: VersionPdfResult = { html, systemVersion, isDraft, chapter: false, priorVersion: null };

  // ── Regression chapter — only for minor versions (e.g. 1.1, 2.3) ──
  if (isMinorVersion(systemVersion)) {
    try {
      const priorVersion = pickPriorVersion(versions, systemVersion);
      if (priorVersion && prior) {
        const zombies = versionZombies(stored, prior);
        // Only inject the chapter when there are actual zombies.
        if (zombies.length > 0) {
          const regHtml = buildRegressionChapterHtml(trendText, zombies);
          if (regHtml) {
            html = injectRegression(html, regHtml);
            result.chapter = true;
            result.priorVersion = priorVersion;
          }
        }
      }
    } catch (regErr) {
      // Regression chapter failure must never block PDF export.
      result.regressionError = regErr;
    }
  }
  result.html = html;
  return result;
}
