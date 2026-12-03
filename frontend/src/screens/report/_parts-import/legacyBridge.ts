import { useMemo } from 'react';
import type { WizScopeInput } from '../../../api/domain';
import type { WizRowView } from '../../../lib/wiz/types';
import { WIZ_PROJECTS, exclusionOf, type WizRow, type WizScope, type WizStatus } from '../../../mocks/ext-import-export';
import { rowToNode } from '../../../mocks/wizRawNodes';
import { useWiz, type WizCtx } from './ctx';

/**
 * TEMPORARY BRIDGE (Phase 6, package S1) between the live contract (`WizLiveCtx`, `WizRowView`) and the fixture-era world that the BULK screen
 * (`BulkMode.tsx`, which still fetches fixture rows) and the FAKE import flow (`useImportFlow.ts`) were written for. Package S2 rewrites both on the real
 * pipeline and DELETES this file (and the two one-line hooks that use it: `useLegacyWiz` in `BulkMode.tsx`, `viewToMockRow` in `useImportFlow.ts`).
 *
 *  - `mockRowToView(row)`  : a fixture `WizRow` as a table row (what the old table showed; the exclusion is the MOCK matcher's, so the bulk screen's own counting and
 *    the table's flags can never disagree);
 *  - `viewToMockRow(view)` : back to a `WizRow` for the fake flow (template plan, fake memory); lossless for a row that came from `mockRowToView`, rebuilt from the
 *    raw node for a live / query / by-id row;
 *  - `useLegacyWiz()`      : the page contract in the fixture-era shape (`WizCtx` with `WizRow` / `WizScope`).
 */

const ORIGIN = new WeakMap<WizRowView, WizRow>();
const VIEW_OF = new WeakMap<WizRow, WizRowView>();

/** A fixture row as a table row. Stable identity per row (the table memoises on it). */
export function mockRowToView(row: WizRow): WizRowView {
  const known = VIEW_OF.get(row);
  if (known) return known;
  const view: WizRowView = {
    id: row.id,
    typeId: row.typeId,
    title: row.title,
    severity: row.severity,
    status: row.status,
    ...(row.result ? { result: row.result } : {}),
    category: row.category,
    resource: row.resource,
    subscription: row.subscription,
    ...(row.path ? { path: row.path } : {}),
    ...(row.namespace ? { namespace: row.namespace } : {}),
    ...(row.principal ? { principal: row.principal } : {}),
    ...(row.remediation ? { remediation: row.remediation } : {}),
    ruleId: row.ruleId,
    createdAt: row.createdAt,
    details: row.details,
    exclusion: exclusionOf(row),
    item: { queryType: row.typeId, node: rowToNode(row) },
  };
  ORIGIN.set(view, row);
  VIEW_OF.set(row, view);
  return view;
}

const STATUSES: readonly string[] = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'];

/** A table row as the fixture-era row the fake flow reads (title, category, resource, severity ...). */
export function viewToMockRow(view: WizRowView): WizRow {
  const origin = ORIGIN.get(view);
  if (origin) return origin;
  const uuid = typeof view.item.node.id === 'string' ? view.item.node.id : view.id;
  return {
    id: view.id,
    typeId: view.typeId,
    title: view.title,
    severity: view.severity,
    status: (STATUSES.includes(view.status) ? view.status : 'OPEN') as WizStatus,
    ...(view.result ? { result: view.result as NonNullable<WizRow['result']> } : {}),
    category: view.category,
    resource: view.resource,
    subscription: view.subscription,
    ...(view.path ? { path: view.path } : {}),
    ...(view.namespace ? { namespace: view.namespace } : {}),
    ...(view.principal ? { principal: view.principal } : {}),
    ...(view.remediation ? { remediation: view.remediation as NonNullable<WizRow['remediation']> } : {}),
    shortId: uuid.slice(0, 8),
    uuid,
    ruleId: view.ruleId,
    createdAt: view.createdAt.slice(0, 10),
    details: view.details,
  };
}

/** Either kind of row: what the shared table accepts while the bulk screen still passes fixture rows. */
export type WizRowLike = WizRowView | WizRow;
export const asRowView = (row: WizRowLike): WizRowView => ('item' in row ? row : mockRowToView(row));

/** The wire scope of a fixture scope (the picked project becomes the picked account). */
function toScopeInput(scope: WizScope | null): WizScopeInput | null {
  if (!scope) return null;
  const pick = scope.pick;
  return { subscription: scope.name, pick: pick ? { id: pick.id, name: pick.name, externalId: pick.detail.split(' · ')[0] ?? '' } : null };
}

/** The fixture scope of the wire scope (a pick that is not one of the demo projects is dropped: the bulk screen is mock-only until S2). */
function toLegacyScope(scope: WizScopeInput | null): WizScope | null {
  if (!scope) return null;
  const project = scope.pick ? (WIZ_PROJECTS.find((p) => p.id === scope.pick?.id) ?? null) : null;
  return { name: scope.subscription, pick: project };
}

/** The page contract in the fixture-era shape, for `BulkMode.tsx` only. */
export function useLegacyWiz(): WizCtx {
  const live = useWiz();
  const { canWrite, connected, scope, setScope, imported, ignored, importRows, ignoreRow } = live;
  return useMemo<WizCtx>(
    () => ({
      canWrite,
      connected,
      scope: toLegacyScope(scope),
      setScope: (next) => setScope(toScopeInput(next)),
      imported,
      ignored,
      importRows: (rows, options) => importRows(rows.map(mockRowToView), options),
      ignoreRow: (row) => ignoreRow(mockRowToView(row)),
    }),
    [canWrite, connected, scope, setScope, imported, ignored, importRows, ignoreRow],
  );
}
