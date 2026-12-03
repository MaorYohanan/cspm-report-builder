import { useCallback, useMemo, useRef, useState, type ChangeEvent, type RefObject } from 'react';
import { messageKeyOf } from '../../api/errorMessages';
import { loadReport, replaceGuardReason } from '../../data/report/versionBridge';
import { useI18n, type MessageKey } from '../../i18n';
import { confirm, toast } from '../../kit/overlays';
import type { DocCtx } from '../../lib/report/doc';
import { checkReport, parseReportFile, type ImportFailure, type ParsedReport } from '../../lib/report/importFile';
import type { LoadOrigin } from '../../data/report/store';

/**
 * Replacing the WORKING REPORT from outside (Phase 5 package B): a stored version (Versions tab), a saved state (Library) or a JSON
 * file the user picked (`useImportReportFile`, for the Phase 7 import button). One flow for all three, always in this order so a
 * file that cannot be loaded never asks a question and nothing is replaced unless the user agreed:
 *
 *   read (fetch / file) -> normalise (`checkReport`) -> REPLACE GUARD (only when something would be lost) -> `loadReport` -> toast
 *
 * Live mode only: the mock screens keep their own demo flow. The viewer role may load (it only writes this browser's report).
 */

export type ReportLoadOutcome = 'loaded' | 'cancelled' | 'failed';

const FAILURE_KEY: Record<ImportFailure, MessageKey> = {
  unreadable: 'scr.report-load.fail.unreadable',
  invalid: 'scr.report-load.fail.invalid',
  'not-report': 'scr.report-load.fail.notReport',
  'future-version': 'scr.report-load.fail.future',
};
export const importFailureKey = (reason: ImportFailure): MessageKey => FAILURE_KEY[reason];

/** The question before the working report is replaced; resolves `true` at once when nothing would be lost. `name` = what is being loaded. */
export function useReplaceGuard(): (name: string) => Promise<boolean> {
  const { t } = useI18n();
  return useCallback(
    async (name) => {
      const reason = replaceGuardReason();
      if (reason === null) return true;
      return confirm({
        title: t('scr.report-load.guard.title'),
        message: t(reason === 'unsaved' ? 'scr.report-load.guard.unsaved' : 'scr.report-load.guard.nonEmpty', { name }),
        danger: true,
        confirmLabel: t('scr.report-load.guard.confirm'),
        cancelLabel: t('common.cancel'),
      });
    },
    [t],
  );
}

export interface LoadRequest {
  origin: LoadOrigin;
  /** Shown to the user: `v1.2`, the library file name, the picked file name. */
  name: string;
  /** Reads the raw JSON (a rejection is shown by its error kind and nothing is replaced). */
  fetchRaw: () => Promise<unknown>;
  /** The sidecar the loaded report starts with: a version names its product and itself; a state / file starts with none. */
  ctx?: Partial<DocCtx>;
  /** Version number for the success text of a stored version (`origin: 'version'`). */
  version?: string;
}

function useReplaceFlow() {
  const { t } = useI18n();
  const guard = useReplaceGuard();
  return useCallback(
    async (parsed: ParsedReport, req: Pick<LoadRequest, 'origin' | 'name' | 'ctx' | 'version'>): Promise<ReportLoadOutcome> => {
      if (!parsed.ok) {
        toast.error(t(FAILURE_KEY[parsed.reason]));
        return 'failed';
      }
      if (!(await guard(req.name))) return 'cancelled';
      const result = loadReport(parsed.raw, { origin: req.origin, ...(req.ctx ? { ctx: req.ctx } : {}) });
      if (!result.ok) {
        toast.error(t(result.reason === 'future-version' ? 'scr.report-load.fail.future' : 'scr.report-load.fail.notReport'));
        return 'failed';
      }
      toast.success(req.origin === 'version' ? t('scr.report-load.loaded.version', { version: req.version ?? req.name.replace(/^v/, '') }) : t('scr.report-load.loaded.file', { name: req.name }));
      const skipped = result.warnings.filter((w) => w.kind === 'finding-skipped').length;
      if (skipped > 0) toast.warning(t('scr.report-load.loaded.skipped', { count: skipped }));
      return 'loaded';
    },
    [t, guard],
  );
}

/** `load(request)`: a stored version or a saved state into the working report. A second call while one is running is ignored. */
export function useReportLoader(): (request: LoadRequest) => Promise<ReportLoadOutcome> {
  const { t } = useI18n();
  const replace = useReplaceFlow();
  const busy = useRef(false);
  return useCallback(
    async (req) => {
      if (busy.current) return 'cancelled';
      busy.current = true;
      try {
        let raw: unknown;
        try {
          raw = await req.fetchRaw();
        } catch (e) {
          toast.error(t(messageKeyOf(e)));
          return 'failed';
        }
        return await replace(checkReport(raw, req.origin), req);
      } finally {
        busy.current = false;
      }
    },
    [t, replace],
  );
}

/** `File.text()` where it exists (browsers), a FileReader otherwise (jsdom). */
function readText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsText(file, 'utf-8');
  });
}

export interface ImportReportFile {
  /** Reads a JSON report file and, after the replace guard, loads it. Shows its own toasts; the outcome says what happened. */
  importFile: (file: File) => Promise<ReportLoadOutcome>;
  /** True while a file is being read. */
  busy: boolean;
  /** Opens the file picker of the hidden input below. */
  open: () => void;
  /** Spread on a hidden `<input>`: `<input {...inputProps} />`. */
  inputProps: { ref: RefObject<HTMLInputElement | null>; type: 'file'; accept: string; hidden: true; 'aria-label': string; onChange: (e: ChangeEvent<HTMLInputElement>) => void };
}

/**
 * JSON-file import of a report (the legacy "Load JSON" button): file -> parse (BL-39 priority defaults filled, as legacy did for files
 * only) -> normalise -> replace guard -> load. Errors: not JSON, not an object, not a report file, newer than this app understands.
 * Wiring the button is Phase 7; the hook is ready for it.
 */
export function useImportReportFile(): ImportReportFile {
  const { t } = useI18n();
  const replace = useReplaceFlow();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const importFile = useCallback(
    async (file: File): Promise<ReportLoadOutcome> => {
      if (running.current) return 'cancelled';
      running.current = true;
      setBusy(true);
      try {
        let text: string;
        try {
          text = await readText(file);
        } catch {
          toast.error(t('scr.report-load.fail.unreadable'));
          return 'failed';
        }
        return await replace(parseReportFile(text), { origin: 'file', name: file.name });
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [t, replace],
  );

  return useMemo(
    () => ({
      importFile,
      busy,
      open: () => inputRef.current?.click(),
      inputProps: {
        ref: inputRef,
        type: 'file' as const,
        accept: '.json,application/json',
        hidden: true as const,
        'aria-label': t('scr.report-load.import.label'),
        onChange: (e: ChangeEvent<HTMLInputElement>) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void importFile(file);
        },
      },
    }),
    [importFile, busy, t],
  );
}
