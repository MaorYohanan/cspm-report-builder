import { useMemo } from 'react';
import { adaptPipelineRows } from '../api/adapters';
import { pickByMode, useDataMode } from '../api/dataMode';
import type { PipelineViewRowLive } from '../api/domain';
import { getPipeline } from '../api/endpoints';
import { qk } from '../api/queryKeys';
import { useApiQuery } from '../api/queryClient';
import { pipelineRowsFrom } from '../screens/overview/_parts/pipelineRows';
import { useProductsStore } from '../screens/products/_parts/store';
import { fromQuery, readyResult, type DataResult } from './result';

/** The 10-minute poll of the overdue monitor (BL-27, wiring spec section 4). */
export const PIPELINE_POLL_MS = 10 * 60_000;

/**
 * PIPELINE domain: one row per product with its scan status, derived from the last PUBLISHED version (never a draft).
 * Feeds the Overview scans table, the sidebar overdue badge and the bell. Mock: derived from the products store.
 * Live: GET /api/pipeline, polled every 10 minutes while the tab is open.
 */
export function usePipeline(): DataResult<PipelineViewRowLive[]> {
  const mode = useDataMode();
  const products = useProductsStore((s) => s.products);
  const versions = useProductsStore((s) => s.versions);
  const mockRows = useMemo(() => pipelineRowsFrom(products, versions), [products, versions]);

  const query = useApiQuery({
    queryKey: qk.pipeline,
    queryFn: ({ signal }) => getPipeline(signal),
    enabled: mode === 'live',
    refetchInterval: PIPELINE_POLL_MS,
  });
  const raw = query.data;
  const liveRows = useMemo(() => (raw ? adaptPipelineRows(raw) : undefined), [raw]);
  const live = fromQuery({ ...query, data: liveRows });
  return pickByMode(mode, readyResult(mockRows), live);
}
