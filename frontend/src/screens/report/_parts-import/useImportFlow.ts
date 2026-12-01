import { useRef, useState } from 'react';
import { useI18n } from '../../../i18n';
import { toast } from '../../../kit/overlays';
import { applyMemory, planSmartTemplates, type MemoryApplyResult, type PlannedTemplate, type WizRow } from '../../../mocks/ext-import-export';
import { useTicker } from './shared/useTicker';

export interface TemplateOffer {
  rows: WizRow[];
  planned: PlannedTemplate[];
}

export interface EnrichState {
  total: number;
  done: number;
  finished: boolean;
}

export interface MemoryReport {
  result: MemoryApplyResult;
  total: number;
}

const ENRICH_TICK_MS = 450;

/**
 * The import pipeline after "import selected": smart-template offer (only when a template matches), the rows land in the
 * report, then AI enrichment runs in the background (floating card) and finally the product memory is carried forward
 * (toast + panel). All timers are cleared on unmount.
 */
export function useImportFlow({ onImported }: { onImported: (rows: readonly WizRow[]) => void }) {
  const { t, n } = useI18n();
  const [offer, setOffer] = useState<TemplateOffer | null>(null);
  const [enrich, setEnrich] = useState<EnrichState | null>(null);
  const [memory, setMemory] = useState<MemoryReport | null>(null);
  const importedRows = useRef<WizRow[]>([]);

  const commit = (rows: readonly WizRow[], templatesApplied: number) => {
    importedRows.current = [...rows];
    onImported(rows);
    setOffer(null);
    toast.success(templatesApplied > 0 ? t('scr.report-wiz-import.import.toastTemplates', { count: n(rows.length), templates: n(templatesApplied) }) : t('scr.report-wiz-import.import.toast', { count: n(rows.length) }));
    setEnrich({ total: rows.length, done: 0, finished: false });
    setMemory(null);
  };

  const begin = (rows: readonly WizRow[]) => {
    if (rows.length === 0) return;
    const planned = planSmartTemplates(rows);
    if (planned.length > 0) setOffer({ rows: [...rows], planned });
    else commit(rows, 0);
  };

  useTicker(enrich !== null && !enrich.finished, ENRICH_TICK_MS, () => {
    if (!enrich || enrich.finished) return;
    const done = Math.min(enrich.total, enrich.done + Math.max(1, Math.ceil(enrich.total / 5)));
    if (done < enrich.total) {
      setEnrich({ ...enrich, done });
      return;
    }
    setEnrich({ ...enrich, done, finished: true });
    const result = applyMemory(importedRows.current);
    setMemory({ result, total: importedRows.current.length });
    toast.success(t('scr.report-wiz-import.enrich.toast', { count: n(importedRows.current.length) }));
    toast.info(t('scr.report-wiz-import.memory.toast', { matched: n(result.matched), loose: n(result.loose), unmatched: n(result.unmatched) }));
  });

  return { offer, enrich, memory, begin, commit, cancelOffer: () => setOffer(null), closeEnrich: () => setEnrich(null) };
}
