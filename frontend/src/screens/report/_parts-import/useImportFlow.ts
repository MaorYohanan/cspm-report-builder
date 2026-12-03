import { useRef, useState } from 'react';
import { useI18n } from '../../../i18n';
import { toast } from '../../../kit/overlays';
import { applyMemory, planSmartTemplates, type MemoryApplyResult, type PlannedTemplate, type WizRow } from '../../../mocks/ext-import-export';
import type { WizRowView } from '../../../lib/wiz/types';
import type { ImportOptions } from './ctx';
import { viewToMockRow } from './legacyBridge';
import { useTicker } from './shared/useTicker';

export interface TemplateOffer {
  rows: WizRow[];
  planned: PlannedTemplate[];
}

/** `offer`: the opt-in card asks whether to enrich; nothing is sent anywhere until the user starts it. */
export interface EnrichState {
  total: number;
  done: number;
  phase: 'offer' | 'running' | 'finished';
}

export interface MemoryReport {
  result: MemoryApplyResult;
  total: number;
  /** The bulk run was partial (some query types failed): entries are not marked stale (legacy stale-guard). */
  staleSkipped: boolean;
}

const ENRICH_TICK_MS = 450;

/**
 * The import pipeline after "import selected". Bulk and query: smart-template offer (only when a template matches), the rows
 * land in the report, the product memory is carried forward (toast + panel) and the user is OFFERED AI enrichment (opt-in:
 * the finding text goes to Gemini, so nothing runs until the user starts it). By-id imports directly: legacy skips the
 * templates, the memory, the filters and the duplicate merge on that path. All timers are cleared on unmount.
 */
export function useImportFlow({ onImported }: { onImported: (rows: readonly WizRow[]) => void }) {
  const { t, n } = useI18n();
  const [offer, setOffer] = useState<TemplateOffer | null>(null);
  const [enrich, setEnrich] = useState<EnrichState | null>(null);
  const [memory, setMemory] = useState<MemoryReport | null>(null);
  const options = useRef<ImportOptions>({ source: 'bulk' });

  const commit = (rows: readonly WizRow[], templatesApplied: number) => {
    const { source, partialRun } = options.current;
    onImported(rows);
    setOffer(null);
    toast.success(templatesApplied > 0 ? t('scr.report-wiz-import.import.toastTemplates', { count: n(rows.length), templates: n(templatesApplied) }) : t('scr.report-wiz-import.import.toast', { count: n(rows.length) }));
    setEnrich({ total: rows.length, done: 0, phase: 'offer' });
    if (source === 'by-id') {
      setMemory(null);
      return;
    }
    const result = applyMemory(rows);
    setMemory({ result, total: rows.length, staleSkipped: partialRun === true });
    toast.info(t('scr.report-wiz-import.memory.toast', { matched: n(result.matched), loose: n(result.loose), unmatched: n(result.unmatched) }));
  };

  /**
   * TEMPORARY BRIDGE (Phase 6 S1): the screens now hand over derived `WizRowView`s; this FAKE flow still works on fixture rows, so they are mapped back (`legacyBridge.ts`).
   * Package S2 replaces the whole flow with the real pipeline (`runImport`, `applyImport`, memory, `planTemplates`, enrichment) and deletes the mapping.
   */
  const begin = (views: readonly WizRowView[], opts: ImportOptions) => {
    if (views.length === 0) return;
    const rows = views.map(viewToMockRow);
    options.current = opts;
    const planned = opts.source === 'by-id' ? [] : planSmartTemplates(rows);
    if (planned.length > 0) setOffer({ rows: [...rows], planned });
    else commit(rows, 0);
  };

  useTicker(enrich !== null && enrich.phase === 'running', ENRICH_TICK_MS, () => {
    if (!enrich || enrich.phase !== 'running') return;
    const done = Math.min(enrich.total, enrich.done + Math.max(1, Math.ceil(enrich.total / 5)));
    if (done < enrich.total) {
      setEnrich({ ...enrich, done });
      return;
    }
    setEnrich({ ...enrich, done, phase: 'finished' });
    toast.success(t('scr.report-wiz-import.enrich.toast', { count: n(enrich.total) }));
  });

  return {
    offer,
    enrich,
    memory,
    begin,
    commit,
    cancelOffer: () => setOffer(null),
    startEnrich: () => setEnrich((s) => (s && s.phase === 'offer' ? { ...s, phase: 'running' } : s)),
    closeEnrich: () => setEnrich(null),
  };
}
