import { LIBRARY_FILES, NOW, REPORT, countByState, type Finding, type LibraryKind } from '../../../../mocks';

export type PdfLang = 'he' | 'en';

export interface ExportEntry {
  id: string;
  name: string;
  kind: LibraryKind;
  /** ISO instant. */
  at: string;
  sizeBytes: number;
  /** Generated outputs are deleted after 30 days. */
  daysLeft: number;
}

export interface PdfOptions {
  golden5: boolean;
  sortBySeverity: boolean;
  lang: PdfLang;
}

/** Pages and size are a rough estimate from the report content (the real number needs a render). */
export function estimatePdf(opts: PdfOptions, report: readonly Finding[]): { pages: number; sizeBytes: number; findings: number } {
  const states = countByState(report);
  // Acknowledged findings are hidden everywhere; excluded ones are listed in a short appendix.
  const findings = report.length - states.acknowledged;
  if (findings === 0) return { pages: 0, sizeBytes: 0, findings: 0 };
  const pages = 4 + Math.ceil(findings * 0.3) + (opts.golden5 ? 1 : 0);
  return { pages, sizeBytes: pages * 168_000, findings };
}

export const pdfName = (lang: PdfLang): string => `${REPORT.productId}-${REPORT.version}${REPORT.status === 'draft' ? '-draft' : ''}-report-${lang}.pdf`;

/** Recent outputs of the current product, newest first (seed of the history card). */
export function seedHistory(): ExportEntry[] {
  return LIBRARY_FILES.filter((f) => f.origin === 'generated' && f.productId === REPORT.productId && f.retentionDaysLeft !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((f) => ({ id: f.id, name: f.name, kind: f.kind, at: f.createdAt, sizeBytes: f.sizeBytes, daysLeft: f.retentionDaysLeft ?? 30 }));
}

export const nowIso = (): string => NOW;

/** Next version label from the current one: major 2.1 -> 3.0, minor 2.1 -> 2.2. */
export function nextVersion(kind: 'major' | 'minor', current: string): string {
  const [maj = '1', min = '0'] = current.split('.');
  return kind === 'major' ? `${Number(maj) + 1}.0` : `${maj}.${Number(min) + 1}`;
}

export type PreviewPage = 'cover' | 'summary' | 'findings';
export const PREVIEW_PAGES: readonly PreviewPage[] = ['cover', 'summary', 'findings'];
