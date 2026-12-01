import { createContext, useContext } from 'react';
import type { WizProject, WizRow } from '../../../mocks/ext-import-export';

/** What every Wiz-import mode needs from the page: permissions, connection, scope, and the shared import/ignore actions. */
export interface WizCtx {
  canWrite: boolean;
  /** false while Wiz is unreachable or rate-limited: fetch and import controls are disabled. */
  connected: boolean;
  /** Subscription / project chosen in the common bar (null = every subscription of the report). */
  scope: WizProject | null;
  imported: ReadonlySet<string>;
  ignored: ReadonlySet<string>;
  /** Starts the import flow (smart-template offer, AI enrichment, memory carry-forward) for these rows. */
  importRows: (rows: readonly WizRow[]) => void;
  /** Asks for confirmation, then marks the row as ignored in Wiz. */
  ignoreRow: (row: WizRow) => Promise<void>;
}

export const WizContext = createContext<WizCtx | null>(null);

export function useWiz(): WizCtx {
  const ctx = useContext(WizContext);
  if (!ctx) throw new Error('useWiz must be used inside the Wiz import page');
  return ctx;
}

/** True when a row can still be picked: not yet imported and not ignored in Wiz. */
export function useSelectable(): (r: WizRow) => boolean {
  const { imported, ignored } = useWiz();
  return (r) => !imported.has(r.id) && !ignored.has(r.id);
}
