import { useMemo } from 'react';
import { useStore } from 'zustand';
import { pickByMode, useDataMode } from '../../api/dataMode';
import { liveReportDoc } from '../../data/report/instances';
import type { ReportDocState } from '../../data/report/store';
import { ddmmyyyyToIso, splitRange } from '../../lib/report/dates';
import type { DocCtx, DocMeta } from '../../lib/report/doc';
import { ENVS, FINDINGS, REPORT, type Env, type KeyTopic } from '../../mocks';

/**
 * The facts about the current report that the rail card, the topbar badge, Overview, Review and Export print, in ONE shape
 * for both data modes: the `REPORT` fixture in mock mode, the working-report document in live mode (a live page never prints a
 * fixture string). The shape is the part of `ReportDetails` those screens read, with dates as ISO text (empty = not set).
 */
export interface ReportFacts {
  live: boolean;
  /** The report target product (live: `ctx.productId`, empty until one is chosen or a version is loaded). */
  productId: string;
  client: string;
  cloud: string;
  envStages: ReadonlyArray<{ env: Env; subscriptions: readonly string[] }>;
  consultant: string;
  team: string;
  organization: string;
  reportDate: string;
  scanFrom: string;
  scanTo: string;
  version: string;
  /** Empty when unknown (live: the app does not know the version of the system that built the report). */
  systemVersion: string;
  status: 'draft' | 'published';
  footer: string;
  language: 'he' | 'en';
  /** Wall-clock ms of the last save (null = not saved in this report yet). */
  savedAt: number | null;
  execSummary: string;
  keyTopics: readonly KeyTopic[];
}

const lines = (text: string): string[] => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

export const MOCK_FACTS: ReportFacts = {
  live: false,
  productId: REPORT.productId,
  client: REPORT.client,
  cloud: REPORT.cloud,
  envStages: REPORT.envStages,
  consultant: REPORT.consultant,
  team: REPORT.team,
  organization: '',
  reportDate: REPORT.reportDate,
  scanFrom: REPORT.scanFrom,
  scanTo: REPORT.scanTo,
  version: REPORT.version,
  systemVersion: REPORT.systemVersion,
  status: REPORT.status,
  footer: REPORT.footer,
  language: REPORT.language,
  savedAt: Date.parse(REPORT.savedAt),
  execSummary: REPORT.execSummary,
  keyTopics: REPORT.keyTopics,
};

/** Pure: the facts of a document (`meta` + sidecar). */
export function factsFromDoc(meta: DocMeta, ctx: Pick<DocCtx, 'productId' | 'loaded' | 'savedAt'>, savedAt: number | null): ReportFacts {
  const subscriptions = lines(meta.subscriptionIds);
  const range = splitRange(meta.range);
  const stages = meta.env.split(',').map((e) => e.trim().toLowerCase());
  return {
    live: true,
    productId: ctx.productId ?? '',
    client: meta.client,
    cloud: meta.cloud,
    envStages: ENVS.filter((e) => stages.includes(e)).map((env) => ({ env, subscriptions })),
    consultant: meta.consultant,
    team: meta.teamName,
    organization: meta.orgName,
    reportDate: ddmmyyyyToIso(meta.reportDate) ?? '',
    scanFrom: ddmmyyyyToIso(range.from) ?? '',
    scanTo: ddmmyyyyToIso(range.to) ?? '',
    version: meta.reportVersion,
    systemVersion: '',
    status: ctx.loaded?.status === 'published' ? 'published' : 'draft',
    footer: meta.footerText,
    language: meta.reportLang === 'en' ? 'en' : 'he',
    savedAt: savedAt ?? ctx.savedAt,
    execSummary: meta.execSummary,
    keyTopics: lines(meta.keyTopics).map((title, i) => ({ id: `kt-line-${i + 1}`, title, body: '' })),
  };
}

/**
 * Selects from the LIVE working-report document, hydrating it first in live mode only: the chrome of every page (sidebar badge,
 * topbar, rail) reads this, and a MOCK page must neither read localStorage nor hydrate any document for it. In mock mode the
 * result is the blank document's value and callers ignore it (`pickByMode`).
 */
export function useLiveDoc<T>(selector: (s: ReportDocState) => T): T {
  if (useDataMode() === 'live') liveReportDoc.getState().hydrate();
  return useStore(liveReportDoc, selector);
}

/** The current report's facts (see `ReportFacts`). Both sources are always read: hook order never depends on the mode. */
export function useReportFacts(): ReportFacts {
  const mode = useDataMode();
  const meta = useLiveDoc((s) => s.meta);
  const ctx = useLiveDoc((s) => s.ctx);
  const savedAt = useLiveDoc((s) => s.persist.savedAt);
  const live = useMemo(() => factsFromDoc(meta, ctx, savedAt), [meta, ctx, savedAt]);
  return pickByMode(mode, MOCK_FACTS, live);
}

/**
 * Findings of the report for the sidebar badge, on EVERY page of the shell. MOCK: the fixture count. LIVE: the working report's
 * count (this hydrates the live document, which reads the autosave once and writes nothing).
 */
export function useReportFindingCount(): number {
  const mode = useDataMode();
  const live = useLiveDoc((s) => s.findings.length);
  return pickByMode(mode, FINDINGS.length, live);
}
