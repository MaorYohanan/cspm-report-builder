import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ExecSummaryFindingInput } from '../../../api/types';
import { EXEC_SUMMARY_MAX_FINDINGS } from '../../../data/ai';
import { calcRiskScore, i18n, isAcknowledgedFinding, type PrintedRiskScore } from '../../../lib/report/html';
import type { Finding } from '../../../mocks';
import { useReportFindings } from '../../_lib';
import { useLiveDoc, useReportFacts } from '../../_lib/useReportFacts';

/** Timer that is cleared on unmount (the AI progress simulations). */
export function useTimers() {
  const ids = useRef<number[]>([]);
  const clear = useCallback(() => {
    ids.current.forEach((i) => window.clearTimeout(i));
    ids.current = [];
  }, []);
  useEffect(() => clear, [clear]);
  const later = useCallback((fn: () => void, ms: number) => {
    ids.current.push(window.setTimeout(fn, ms));
  }, []);
  return { later, clear };
}

/* ------------------------------------------------------------------ AI payloads (live) */
/** The server takes at most this many findings per AI call; the cards refuse above it BEFORE sending. */
export const AI_MAX_FINDINGS = EXEC_SUMMARY_MAX_FINDINGS;

/** What a report finding looks like to the AI mappers (the working report's legacy shape; extra keys are ignored). */
export interface AiSourceFinding {
  title?: unknown;
  severity?: unknown;
  category?: unknown;
  exception?: { active?: unknown; kind?: unknown } | null;
}

/**
 * Executive-summary payload, as the legacy button built it (export.js:1171-1238): acknowledged findings are left out (they are not in the report),
 * the rest map to `{title, severity, category, exception: {active, kind}}`. `kind` is sent only when the finding has one.
 */
export function execSummaryPayload(findings: readonly AiSourceFinding[]): ExecSummaryFindingInput[] {
  return findings
    .filter((f) => !isAcknowledgedFinding(f))
    .map((f) => {
      const kind = f.exception && typeof f.exception.kind === 'string' && f.exception.kind ? f.exception.kind : undefined;
      return {
        title: String(f.title || ''),
        severity: String(f.severity || ''),
        category: String(f.category || ''),
        exception: { active: !!(f.exception && f.exception.active), ...(kind ? { kind } : {}) },
      };
    });
}

/** Key-topics payload (export.js:1240-1300): acknowledged findings left out, `{title, severity}` only. */
export function keyTopicsPayload(findings: readonly AiSourceFinding[]): Array<{ title: string; severity: string }> {
  return findings.filter((f) => !isAcknowledgedFinding(f)).map((f) => ({ title: String(f.title || ''), severity: String(f.severity || '') }));
}

/** Why the AI buttons cannot be used for this many findings (checked before anything is sent); `null` = fine. */
export type AiCountBlock = 'none' | 'tooMany';
export const aiCountBlock = (count: number): AiCountBlock | null => (count === 0 ? 'none' : count > AI_MAX_FINDINGS ? 'tooMany' : null);

/** The working report's findings in the AI source shape (live mode only; `[]` in mock mode, where nothing is ever sent). */
export function useAiSourceFindings(): readonly AiSourceFinding[] {
  const live = useReportFacts().live;
  const doc = useLiveDoc((s) => s.findings);
  return useMemo(() => (live ? doc : []), [live, doc]);
}

/** Appends proposed topic lines to the current text, skipping lines already there (trimmed, case-insensitive). */
export function mergeTopicLines(current: string, proposed: readonly string[]): string {
  const have = new Set(current.split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean));
  const add = proposed.filter((l) => {
    const k = l.trim().toLowerCase();
    if (!k || have.has(k)) return false;
    have.add(k);
    return true;
  });
  if (add.length === 0) return current;
  return current.trim() ? `${current.replace(/\s+$/, '')}\n${add.join('\n')}` : add.join('\n');
}

/** One topic per non-empty trimmed line of the AI's answer. */
export const topicLines = (text: string): string[] => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/* ------------------------------------------------------------------ what the PDF prints (Golden 5, risk) */
/** A finding as the report builder sees it for the Golden 5 chapter and the printed risk score. */
export interface PrintRow {
  id: string;
  title: string;
  severity: string;
  impact: string;
  recs: string[];
  /** `{active: true}` for every kind of exception (excluded, temporary, acknowledged): the builder skips those for Golden 5 and scores them 0. */
  exception: { active: boolean } | null;
}

const fromUi = (f: Finding): PrintRow => ({
  id: f.id,
  title: f.title,
  severity: f.severity,
  impact: f.impact,
  recs: [...f.recommendations],
  exception: f.state === 'normal' ? null : { active: true },
});

/**
 * The findings the PDF builder reads. LIVE: the working report's own findings (so `selectGolden5` and `calcRiskScore` see exactly what the export
 * sees). MOCK: the fixture rows mapped by state (anything but `normal` is an active exception). `empty` is the mock `?state=empty`.
 */
export function usePrintRows(empty = false): PrintRow[] {
  const live = useReportFacts().live;
  const doc = useLiveDoc((s) => s.findings);
  const ui = useReportFindings(empty);
  return useMemo(
    () =>
      live
        ? empty
          ? []
          : doc.map((f) => ({ id: f.id, title: f.title, severity: f.severity, impact: f.impact, recs: f.recs, exception: f.exception.active ? { active: true } : null }))
        : ui.map(fromUi),
    [live, empty, doc, ui],
  );
}

export interface PrintedRisk extends PrintedRiskScore {
  /** The label as the PDF prints it in the report language (`t[level]`, else the Hebrew label). */
  text: string;
}

/** The risk score the PDF prints (percent and label), through the ported `calcRiskScore`. This is NOT Review's 4/3/2/1 score: the scales differ (decision D10). */
export function printedRisk(rows: readonly Pick<PrintRow, 'severity' | 'exception'>[], lang: 'he' | 'en'): PrintedRisk {
  const r = calcRiskScore(rows);
  const table = i18n[lang] as unknown as Record<string, string | undefined>;
  return { ...r, text: (r.level && table[r.level]) || r.label };
}
