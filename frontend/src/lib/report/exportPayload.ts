import { omitAcknowledgedFindings, stripInternalExportFields } from '@legacy/export-sanitize.js';
import { normalizeEnvStages, normalizeReportDate } from './fileName';
import { isValidDataUrl } from './html/escape';
import type { LegacyFinding, LegacyMeta, LegacySnapshot } from './legacy';

/**
 * WHITELISTING builders for the request bodies of the four server exports (decision D3, risk R3). The data layer sends exactly what these return,
 * so nothing local to the browser can leave by accident: the half-typed form (`formDraft`), the notes, the Wiz import key (`_wizSourceId`), the client
 * `uid` and the cover image never appear in a body. Pure: it takes a snapshot ALREADY built by `buildSnapshot(doc, 'render')` and the report HTML as a
 * STRING (the HTML builder lives elsewhere), and returns new objects (the input is never mutated).
 *
 * What each body holds (verified against `backend/routes/reports.py` and `backend/services/pdf_service.py`):
 *   PDF   `{html, meta}`  meta = ONLY client, cloud, env, reportDate, consultant, teamName, footerText (the header / footer / server file name read these seven)
 *   ZIP   `{html, meta, findings}`   meta = the render meta minus `coverImage`; findings = `stripInternalExportFields(omitAcknowledgedFindings(...))`, then scrubbed
 *   HTML  `{version, meta, findings}`  the interactive viewer's snapshot: same meta and findings as the ZIP (the legacy page sent the WHOLE snapshot, form draft
 *                                       and cover image included: a leak)
 *   XLSX  `{meta, findings}`          same meta and findings
 * `meta.env` and `meta.reportDate` go out the way the legacy DOM held them (env: known stages, DOM order, comma-joined; date: `DD/MM/YYYY`) so the PDF header and
 * every file name match the old output.
 */

/** The only `meta` keys render-pdf receives. */
export const PDF_META_KEYS = ['client', 'cloud', 'env', 'reportDate', 'consultant', 'teamName', 'footerText'] as const;
export type PdfMetaKey = (typeof PDF_META_KEYS)[number];
export type PdfMeta = Record<PdfMetaKey, string>;

export type ExportFinding = Record<string, unknown>;

export interface PdfBody {
  html: string;
  meta: PdfMeta;
}
export interface ZipBody {
  html: string;
  meta: Record<string, unknown>;
  findings: ExportFinding[];
}
export interface InteractiveHtmlBody {
  version: number;
  meta: Record<string, unknown>;
  findings: ExportFinding[];
}
export interface XlsxBody {
  meta: Record<string, unknown>;
  findings: ExportFinding[];
}

const text = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));

/** The seven keys of the PDF meta, as the legacy page sent them (normalised env and date; everything a string). */
export function buildPdfMeta(meta: Partial<LegacyMeta> | null | undefined): PdfMeta {
  const m = meta ?? {};
  return {
    client: text(m.client),
    cloud: text(m.cloud),
    env: normalizeEnvStages(text(m.env)).join(','),
    reportDate: normalizeReportDate(text(m.reportDate)),
    consultant: text(m.consultant),
    teamName: text(m.teamName),
    footerText: text(m.footerText),
  };
}

/** The meta of the ZIP / interactive HTML / XLSX bodies: every render meta key except the cover image, with env and date normalised. */
export function buildExportMeta(meta: Partial<LegacyMeta> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(meta ?? {}) };
  delete out.coverImage;
  if ('env' in out) out.env = normalizeEnvStages(text(out.env)).join(',');
  if ('reportDate' in out) out.reportDate = normalizeReportDate(text(out.reportDate));
  return out;
}

/** Keys that exist only in the browser. The render snapshot never has them; the scrub is the safety net the leak tests prove. */
const LOCAL_ONLY_FINDING_KEYS = ['uid', 'notes', '_wizSourceId'] as const;

/**
 * The findings of a customer-facing file: acknowledged ones removed (BL-23), the internal bookkeeping stripped by the LEGACY helpers
 * (`export-sanitize.js`, imported unchanged), then the browser-only keys scrubbed. New array, new objects.
 */
export function exportFindings(findings: ReadonlyArray<LegacyFinding | ExportFinding> | null | undefined): ExportFinding[] {
  return stripInternalExportFields(omitAcknowledgedFindings(findings ?? [])).map((f) => {
    const copy: ExportFinding = { ...(f as ExportFinding) };
    for (const key of LOCAL_ONLY_FINDING_KEYS) delete copy[key];
    // Every `_`-prefixed key is browser bookkeeping (the full resource list behind a capped "and N more" line, the Wiz import key, ...): the server and the
    // customer-facing files never read them (checked in backend/ and templates/), and `_resources` would hand over the complete resource list. The JSON
    // configuration is built elsewhere and keeps them for the round trip.
    for (const key of Object.keys(copy)) if (key.startsWith('_')) delete copy[key];
    return copy;
  });
}

export const buildPdfBody = (html: string, snapshot: Pick<LegacySnapshot, 'meta'>): PdfBody => ({ html, meta: buildPdfMeta(snapshot.meta) });

export const buildZipBody = (html: string, snapshot: Pick<LegacySnapshot, 'meta' | 'findings'>): ZipBody => ({
  html,
  meta: buildExportMeta(snapshot.meta),
  findings: exportFindings(snapshot.findings),
});

/** `buildSnapshot(doc, 'render')` minus `meta.coverImage`, nothing else: never `formDraft`, extras, notes, `_wizSourceId` or uid. */
export const buildInteractiveHtmlBody = (snapshot: Pick<LegacySnapshot, 'version' | 'meta' | 'findings'>): InteractiveHtmlBody => ({
  version: snapshot.version,
  meta: buildExportMeta(snapshot.meta),
  findings: exportFindings(snapshot.findings).map(onlyImageEvidence),
});

/** Security audit L10 / FE-4: the interactive file assigns evidence to `<img src>`, so only real image data URLs go in (the file also re-checks on load). */
function onlyImageEvidence(f: ExportFinding): ExportFinding {
  return Array.isArray(f.evidence) ? { ...f, evidence: f.evidence.filter((ev) => isValidDataUrl(ev)) } : f;
}

export const buildXlsxBody = (snapshot: Pick<LegacySnapshot, 'meta' | 'findings'>): XlsxBody => ({
  meta: buildExportMeta(snapshot.meta),
  findings: exportFindings(snapshot.findings),
});

/**
 * The JSON configuration file (`buildSnapshot(doc, 'file')`, pretty-printed by the caller): kept whole for the round trip (the cover image and the `_` memory
 * fields included), minus what is browser-only: notes, `_wizSourceId`, uid and the half-typed form.
 */
export function buildJsonConfig(snapshot: LegacySnapshot): LegacySnapshot {
  const out: LegacySnapshot = {
    ...snapshot,
    findings: snapshot.findings.map((f) => {
      const copy: Record<string, unknown> = { ...f };
      for (const key of LOCAL_ONLY_FINDING_KEYS) delete copy[key];
      return copy as LegacyFinding;
    }),
  };
  delete out.formDraft;
  return out;
}

/* ------------------------------------------------------------------ size and the 20 MB cap */

/**
 * The caps of the export routes (reports.py). ZIP, interactive HTML and XLSX count the raw request body in BYTES against 20 MB (:181, :236, :286).
 * `render-pdf` counts the CHARACTERS (Python code points) of `html` against 20 MB (:108) and the whole body is limited only by Flask's global 50 MB
 * (`MAX_CONTENT_LENGTH`, app.py:259). The local check mirrors that exactly, so it never refuses what the server would accept.
 */
export const EXPORT_MAX_BYTES = 20 * 1024 * 1024;
/** From this share of the cap the page warns before the server could refuse (evidence images are base64 and dominate the size). */
export const EXPORT_WARN_BYTES = Math.round(EXPORT_MAX_BYTES * 0.75);
/** Flask's global cap on any request body (answers an HTML 413 page); the only body limit of render-pdf. */
export const EXPORT_PDF_BODY_MAX_BYTES = 50 * 1024 * 1024;

/** UTF-8 length of a string without allocating the encoded bytes (a surrogate pair is 4 bytes; a lone surrogate encodes as U+FFFD, 3 bytes, like TextEncoder). */
export function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      const d = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        i += 1;
      } else n += 3;
    } else n += 3;
  }
  return n;
}

/** The exact size in bytes of the JSON request body the client sends for `body` (`JSON.stringify` + UTF-8, what `fetch` puts on the wire). */
export function payloadBytes(body: unknown): number {
  const json = JSON.stringify(body);
  return json === undefined ? 0 : utf8Length(json);
}

export type CapLevel = 'ok' | 'near' | 'over';
export interface CapCheck {
  level: CapLevel;
  bytes: number;
  max: number;
  warnAt: number;
}

/** `ok` below 75 % of the cap, `near` from 75 % up to the cap (warn, still send), `over` above 20 MB (refuse locally: the server answers 413 anyway). */
export function checkCap(bytes: number): CapCheck {
  return { level: bytes > EXPORT_MAX_BYTES ? 'over' : bytes >= EXPORT_WARN_BYTES ? 'near' : 'ok', bytes, max: EXPORT_MAX_BYTES, warnAt: EXPORT_WARN_BYTES };
}

/** Characters the way the server counts them (`len(str)` in Python = code points): a surrogate pair is ONE, unlike `String.length`. */
export function codePointLength(s: string): number {
  let n = s.length;
  for (let i = 0; i + 1 < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n -= 1;
        i += 1;
      }
    }
  }
  return n;
}

export interface PdfCapCheck extends CapCheck {
  /** Total request body bytes (limited by the global 50 MB only). */
  bodyBytes: number;
  bodyMax: number;
  /** Which limit refused it (`over` only): the html characters (20 MB) or the whole body (50 MB). */
  reason: 'chars' | 'bodyBytes' | null;
}

/**
 * The PDF kind: `bytes`/`max`/`warnAt` of the result are measured in html CHARACTERS (the number reports.py:108 compares with 20 MB). `over` = more than 20 M
 * characters, or a body over 50 MB; `near` = from 75 % of the character limit. A Hebrew-heavy html of 10 M characters (about 20 MB of bytes) is `ok`.
 */
export function checkPdfCap(htmlChars: number, bodyBytes: number): PdfCapCheck {
  const overChars = htmlChars > EXPORT_MAX_BYTES;
  const overBody = bodyBytes > EXPORT_PDF_BODY_MAX_BYTES;
  const level: CapLevel = overChars || overBody ? 'over' : htmlChars >= EXPORT_WARN_BYTES ? 'near' : 'ok';
  return { level, bytes: htmlChars, max: EXPORT_MAX_BYTES, warnAt: EXPORT_WARN_BYTES, bodyBytes, bodyMax: EXPORT_PDF_BODY_MAX_BYTES, reason: overChars ? 'chars' : overBody ? 'bodyBytes' : null };
}
