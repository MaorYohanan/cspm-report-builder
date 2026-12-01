import { createContext, useContext } from 'react';
import { exclusionOf, type RowExclusion, type WizRow, type WizScope } from '../../../mocks/ext-import-export';

/** Where a batch of rows comes from: the three legacy import paths do not behave alike (by-id skips every filter). */
export type ImportSource = 'bulk' | 'query' | 'by-id';

export interface ImportOptions {
  source: ImportSource;
  /** Some query types failed in the bulk run: the memory step must not mark entries stale (stale-guard). */
  partialRun?: boolean;
}

/** What every Wiz-import mode needs from the page: permissions, connection, scope, and the shared import/ignore actions. */
export interface WizCtx {
  canWrite: boolean;
  /** false while Wiz is unreachable, rate-limited or not configured: fetch and import controls are disabled. */
  connected: boolean;
  /** The subscription field (typed text + the picked project, if any); null = empty (query and by-id then search every subscription, bulk needs one). */
  scope: WizScope | null;
  /** Replaces the subscription field (a loaded preset restores its subscription this way). */
  setScope: (scope: WizScope | null) => void;
  imported: ReadonlySet<string>;
  ignored: ReadonlySet<string>;
  /**
   * Starts the import flow for these rows. Bulk and query run the smart-template offer and the product-memory carry-forward;
   * by-id imports directly (legacy: no templates, no memory, no filter, no duplicate merge).
   */
  importRows: (rows: readonly WizRow[], options: ImportOptions) => void;
  /** Asks (with an optional reason), then marks the row as ignored in Wiz. */
  ignoreRow: (row: WizRow) => Promise<void>;
}

export const WizContext = createContext<WizCtx | null>(null);

export function useWiz(): WizCtx {
  const ctx = useContext(WizContext);
  if (!ctx) throw new Error('useWiz must be used inside the Wiz import page');
  return ctx;
}

/**
 * True when a row can still be picked: not yet imported, not ignored in Wiz, and (unless it came from by-id, which applies
 * no filter at all) not excluded by the built-in filter or an active rule.
 */
export function useSelectable(options: { byId?: boolean } = {}): (r: WizRow) => boolean {
  const { imported, ignored } = useWiz();
  return (r) => !imported.has(r.id) && !ignored.has(r.id) && (options.byId === true || exclusionOf(r) === null);
}

export type { RowExclusion };
