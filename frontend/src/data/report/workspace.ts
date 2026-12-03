import { useMemo } from 'react';
import { useStore } from 'zustand';
import type { Workspace } from '../../screens/report/_parts/model';
import { liveReportDoc } from './instances';
import { docToWork } from './workFinding';
import { createWorkspaceOps } from './workspaceOps';

/**
 * LIVE implementation of the Findings workspace's `Workspace` interface: reads the working-report document (restored from the
 * autosave) and writes every edit back through the store (`workspaceOps.ts`), so autosave, `rev` and the hash follow.
 * Called in BOTH modes (hook order never depends on the mode) but hydrates the live document only when `enabled`; in mock mode
 * it stays an empty, unused view.
 *
 * Rows are `docToWork(finding)`, memoised per document finding: after a patch only the patched row is a new object, so the
 * memoised derivations above (filter, sort, counts) and the virtualised grid re-render just what changed.
 */
export function useStoreWorkspace(enabled: boolean, canWrite: boolean): Workspace {
  if (enabled) liveReportDoc.getState().hydrate();
  const docFindings = useStore(liveReportDoc, (s) => s.findings);
  const findings = useMemo(() => docFindings.map(docToWork), [docFindings]);
  const ops = useMemo(() => createWorkspaceOps(liveReportDoc, () => canWrite), [canWrite]);
  return useMemo(() => ({ findings, ...ops }), [findings, ops]);
}
