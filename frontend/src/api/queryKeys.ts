import type { QueryClient } from '@tanstack/react-query';
import type { AuditLogQuery } from './types';

/**
 * THE query keys of the live data layer. Every `useQuery` of src/data/* takes its key from here and every mutation
 * invalidates through `invalidate` below, so a key is never typed twice. Keys are arrays, most general first, so
 * `invalidateQueries({queryKey: qk.products.all})` also hits detail keys.
 */
export const qk = {
  session: ['session'] as const,
  health: ['health'] as const,
  products: {
    all: ['products'] as const,
    list: ['products', 'list'] as const,
    detail: (id: string) => ['products', 'detail', id] as const,
  },
  pipeline: ['pipeline'] as const,
  versions: {
    all: ['versions'] as const,
    list: (productId: string) => ['versions', productId, 'list'] as const,
    detail: (productId: string, version: string) => ['versions', productId, 'detail', version] as const,
  },
  scanStatus: (productId: string, snapshotId: number) => ['scan-status', productId, snapshotId] as const,
  exceptions: ['exceptions'] as const,
  memory: (productId: string) => ['memory', productId] as const,
  audit: (query: AuditLogQuery) => ['audit-log', query] as const,
  templates: ['templates', 'active'] as const,
};

/**
 * What a write makes stale. Call the matching function in `onSuccess` of the mutation (src/data README: one line per action).
 *  - a product change moves the registry, the pipeline status / overdue badge and (on delete) exceptions + memory
 *  - a version save / publish / delete moves the versions list, the product's latest version, the pipeline (publish) and exceptions (publish)
 *  - a memory write moves only that product's memory
 *  - a scan start creates a draft (versions + products) and is polled through `qk.scanStatus`
 */
export const invalidate = {
  productChanged: (qc: QueryClient, productId?: string): Promise<unknown> =>
    Promise.all([
      qc.invalidateQueries({ queryKey: qk.products.all }),
      qc.invalidateQueries({ queryKey: qk.pipeline }),
      ...(productId ? [qc.invalidateQueries({ queryKey: qk.versions.list(productId) })] : []),
    ]),
  productDeleted: (qc: QueryClient, productId: string): Promise<unknown> => {
    qc.removeQueries({ queryKey: qk.versions.list(productId) });
    qc.removeQueries({ queryKey: qk.memory(productId) });
    return Promise.all([qc.invalidateQueries({ queryKey: qk.products.all }), qc.invalidateQueries({ queryKey: qk.pipeline }), qc.invalidateQueries({ queryKey: qk.exceptions })]);
  },
  versionChanged: (qc: QueryClient, productId: string): Promise<unknown> =>
    Promise.all([
      qc.invalidateQueries({ queryKey: qk.versions.list(productId) }),
      qc.invalidateQueries({ queryKey: qk.products.all }),
      qc.invalidateQueries({ queryKey: qk.pipeline }),
      qc.invalidateQueries({ queryKey: qk.exceptions }),
    ]),
  memoryChanged: (qc: QueryClient, productId: string): Promise<unknown> => qc.invalidateQueries({ queryKey: qk.memory(productId) }),
  session: (qc: QueryClient): Promise<unknown> => qc.invalidateQueries({ queryKey: qk.session }),
};
