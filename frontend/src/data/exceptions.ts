import { useCallback, useMemo, useState } from 'react';
import { adaptExceptions } from '../api/adapters';
import { pickByMode, useDataMode } from '../api/dataMode';
import type { ExceptionLive, ExceptionsResult } from '../api/domain';
import { listExceptions } from '../api/endpoints';
import { qk } from '../api/queryKeys';
import { useApiQuery } from '../api/queryClient';
import { EXCEPTIONS, NOW, PRODUCTS_WITHOUT_PUBLISHED, PRODUCT_BY_ID } from '../mocks';
import { useScreenState } from '../screens/_lib';
import { fromQuery, readyResult, type DataResult } from './result';

/**
 * EXCEPTIONS domain: the cross-product list of the ACTIVE exceptions of each product's latest PUBLISHED version
 * (`GET /api/exceptions`; a draft is never read). Read-only: exceptions are created and removed from the findings screen.
 * The API has no author, no exception date and no report version, so the domain type has none either.
 *
 * `refresh` re-reads the list: the screen shows a spinner while it runs and a toast when it settles. It rejects with an
 * `ApiError` when the re-read fails (the previous rows stay on screen).
 */
export interface ExceptionsActions {
  refresh: () => Promise<void>;
}

export type ExceptionsData = DataResult<ExceptionsResult> & {
  /** Instant of the last successful read (ISO). */
  updatedAt: string;
  actions: ExceptionsActions;
};

/* ------------------------------------------------------------------ mock implementation (the fixtures) */
const MOCK_REFRESH_MS = 900;

function useMockExceptions(): ExceptionsData {
  const { state } = useScreenState();
  const [updatedAt, setUpdatedAt] = useState<string>(NOW);
  const data = useMemo<ExceptionsResult>(() => {
    if (state === 'empty') return { records: [], withoutPublished: [] };
    const records: ExceptionLive[] = EXCEPTIONS.map((r) => ({ ...r, productName: PRODUCT_BY_ID.get(r.productId)?.name ?? r.productId }));
    return { records, withoutPublished: PRODUCTS_WITHOUT_PUBLISHED.map((id) => ({ productId: id, productName: PRODUCT_BY_ID.get(id)?.name ?? id })) };
  }, [state]);
  const refresh = useCallback(
    () =>
      new Promise<void>((resolve) => {
        window.setTimeout(() => {
          setUpdatedAt(new Date().toISOString());
          resolve();
        }, MOCK_REFRESH_MS);
      }),
    [],
  );
  return { ...readyResult(data), updatedAt, actions: { refresh } };
}

/* ------------------------------------------------------------------ live implementation (react-query) */
function useLiveExceptions(enabled: boolean): ExceptionsData {
  const query = useApiQuery({ queryKey: qk.exceptions, queryFn: ({ signal }) => listExceptions(signal), enabled });
  const raw = query.data;
  const data = useMemo(() => (raw ? adaptExceptions(raw) : undefined), [raw]);
  const { refetch } = query;
  const refresh = useCallback(async () => {
    const res = await refetch();
    if (res.isError) throw res.error;
  }, [refetch]);
  const updatedAt = query.dataUpdatedAt ? new Date(query.dataUpdatedAt).toISOString() : '';
  return { ...fromQuery({ ...query, data }), updatedAt, actions: { refresh } };
}

export function useExceptions(): ExceptionsData {
  const mode = useDataMode();
  const mock = useMockExceptions();
  const live = useLiveExceptions(mode === 'live');
  return pickByMode(mode, mock, live);
}
