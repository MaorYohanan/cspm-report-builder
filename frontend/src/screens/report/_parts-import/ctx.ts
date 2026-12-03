import { createContext, useContext } from 'react';
import type { WizScopeInput } from '../../../api/domain';
import type { WizActions } from '../../../data/wiz';
import type { ImportPath, WizQueryTypeId, WizResolvedSubscription, WizRowView, WizRuleInput } from '../../../lib/wiz/types';
import { exclusionOf, type RowExclusion, type WizRow, type WizScope } from '../../../mocks/ext-import-export';

/** Where a batch of rows comes from: the three legacy import paths do not behave alike (by-id skips every filter). */
export type ImportSource = ImportPath;

export interface ImportOptions {
  source: ImportSource;
  /** Some query types failed in the bulk run: the memory step must not mark entries stale (stale-guard). */
  partialRun?: boolean;
  /** LIVE bulk: the types whose stage failed or never ran (they count as incomplete for the stale guard; `partialRun` is `failedTypes.length > 0`). */
  failedTypes?: readonly WizQueryTypeId[];
}

/**
 * What every Wiz-import mode needs from the page: permissions, connection, scope, and the shared import/ignore actions.
 *
 * Generic so the SAME contract serves both worlds: the mock screen uses the defaults (fixture `WizRow`, mock `WizScope`); the live screens use `WizLiveCtx`
 * below (derived `WizRowView`, the account-id aware `WizScopeInput`). The mock screen keeps compiling and passing until the Integration package swaps the provider.
 */
export interface WizCtx<Row extends { id: string } = WizRow, Scope = WizScope> {
  canWrite: boolean;
  /** false while Wiz is unreachable, rate-limited or not configured: fetch and import controls are disabled. */
  connected: boolean;
  /** The subscription field (typed text + the picked project, if any); null = empty (query and by-id then search every subscription, bulk needs one). */
  scope: Scope | null;
  /** Replaces the subscription field (a loaded preset restores its subscription this way). */
  setScope: (scope: Scope | null) => void;
  imported: ReadonlySet<string>;
  ignored: ReadonlySet<string>;
  /**
   * Starts the import flow for these rows. Bulk and query run the smart-template offer and the product-memory carry-forward;
   * by-id imports directly (legacy: no templates, no memory, no filter, no duplicate merge).
   */
  importRows: (rows: readonly Row[], options: ImportOptions) => void;
  /** Asks (with an optional reason), then marks the row as ignored in Wiz. */
  ignoreRow: (row: Row) => Promise<void>;
}

/** The user rules as the import screens see them. Decision D1: while `loading` or `failed`, query and bulk import are BLOCKED (with a retry); by-id is unaffected. */
export type WizRulesState = { status: 'loading' } | { status: 'failed'; retry: () => void } | { status: 'ready'; rules: readonly WizRuleInput[] };

/**
 * THE LIVE CONTRACT (Phase 6, frozen by the Foundation): P2 (connection, scope, query), P3 (bulk), P4 (rows, by-id, ignore) and P5 (import flow) all read
 * the page through this one shape; the Integration package provides it from `WizImport.tsx`.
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
};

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
