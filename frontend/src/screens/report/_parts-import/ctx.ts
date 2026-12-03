import { createContext, useContext } from 'react';
import type { WizScopeInput } from '../../../api/domain';
import type { WizActions } from '../../../data/wiz';
import type { ImportPath, WizItem, WizQueryTypeId, WizResolvedSubscription, WizRowView, WizRuleInput } from '../../../lib/wiz/types';

/** Where a batch of rows comes from: the three legacy import paths do not behave alike (by-id skips every filter). */
export type ImportSource = ImportPath;

export interface ImportOptions {
  source: ImportSource;
  /** Some query types failed in the bulk run: the memory step must not mark entries stale (stale-guard). */
  partialRun?: boolean;
  /** LIVE bulk: the types whose stage failed or never ran (they count as incomplete for the stale guard; `partialRun` is `failedTypes.length > 0`). */
  failedTypes?: readonly WizQueryTypeId[];
  /** Query path (additive, S1): the fetch was complete (no next page): `ImportInput.complete`, the stale-memory guard. */
  complete?: boolean;
  /** Query path (additive, S1): EVERY node the fetch returned, not only the chosen ones: `ImportInput.seen` (memory carry-forward counts them as seen). */
  seen?: readonly WizItem[];
  /** Bulk "start fresh" (decision D5): the report is replaced AT COMMIT TIME (`ImportPlan.replaceAll`: a backup is taken and the success toast offers an Undo). */
  replaceAll?: boolean;
}

/**
 * What every Wiz-import mode needs from the page: permissions, connection, scope, and the shared import/ignore actions. The rows are the derived `WizRowView`s,
 * the scope is the account-id aware `WizScopeInput` (the same contract in mock and live mode).
 */
export interface WizCtx<Row extends { id: string } = WizRowView, Scope = WizScopeInput> {
  canWrite: boolean;
  /** false while Wiz is unreachable, rate-limited or not configured: fetch and import controls are disabled. */
  connected: boolean;
  /** The subscription field (typed text + the picked account, if any); null = empty (query and by-id then search every subscription, bulk needs one). */
  scope: Scope | null;
  /** Replaces the subscription field (a loaded preset restores its subscription this way). */
  setScope: (scope: Scope | null) => void;
  imported: ReadonlySet<string>;
  ignored: ReadonlySet<string>;
  /**
   * Starts the import flow for these rows. Bulk and query run the smart-template offer and the product-memory carry-forward;
   * by-id imports directly (legacy: no templates, no memory, no filter, no duplicate merge). Resolves true when the report was changed (false: cancelled, refused or nothing to import).
   */
  importRows: (rows: readonly Row[], options: ImportOptions) => Promise<boolean>;
  /** Asks (with an optional reason), then marks the row as ignored in Wiz. */
  ignoreRow: (row: Row) => Promise<void>;
}

/** The user rules as the import screens see them. Decision D1: while `loading` or `failed`, query and bulk import are BLOCKED (with a retry); by-id is unaffected. */
export type WizRulesState = { status: 'loading' } | { status: 'failed'; retry: () => void } | { status: 'ready'; rules: readonly WizRuleInput[] };

/**
 * THE LIVE CONTRACT (Phase 6, frozen by the Foundation): P2 (connection, scope, query), P3 (bulk), P4 (rows, by-id, ignore) and P5 (import flow) all read
 * the page through this one shape; `WizImport.tsx` provides it (package S1) for the mock and the live data mode alike.
 *  - `scope` is the typed text + the picked account (ids are sent only while the text still equals the picked name: `api/adapters` `wizScopeFields`);
 *  - `rules` is what `classify()` filters with; `resolved` is what the server resolved the subscription text to (the last fetch's `resolvedSubscription`, null before
 *    any), used by the import for `_sourceSubscription` and the Wiz reference;
 *  - `actions` are the fetch / ignore calls (`useWizActions`: budgeted, abortable); `importRows` and `ignoreRow` get derived rows, whose `.item` is the raw node.
 */
export type WizLiveCtx = WizCtx<WizRowView, WizScopeInput> & {
  rules: WizRulesState;
  resolved: WizResolvedSubscription | null;
  setResolved: (resolved: WizResolvedSubscription | null) => void;
  actions: WizActions;
  /**
   * A fetch finished (S2, additive): the query screen calls it after each fetch, the bulk screen after a run. The page uses it to offer the auto-fill of the report details
   * (`autofill.ts`: only while the report client is empty). `resolved` is what the server resolved the subscription text to (bulk), null for a query.
   */
  fetched: (info: { path: 'query' | 'bulk'; items: readonly WizItem[]; resolved: WizResolvedSubscription | null }) => void;
};

export const WizContext = createContext<WizLiveCtx | null>(null);

/** The live contract of the page; throws outside the Wiz import page. */
export function useWiz(): WizLiveCtx {
  const ctx = useContext(WizContext);
  if (!ctx) throw new Error('useWiz must be used inside the Wiz import page');
  return ctx;
}

/**
 * True when a row can still be picked: not yet imported, not ignored in Wiz, and (unless it came from by-id, which applies
 * no filter at all) not excluded by the built-in filter or an active rule (`row.exclusion`, set by `classify` with the active rules).
 */
export function useSelectable(options: { byId?: boolean } = {}): (r: WizRowView) => boolean {
  const { imported, ignored } = useWiz();
  return (r) => !imported.has(r.id) && !ignored.has(r.id) && (options.byId === true || r.exclusion === null);
}
