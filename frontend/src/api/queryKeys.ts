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
    /** Everything cached for one product's versions (the list and every stored version). */
    product: (productId: string) => ['versions', productId] as const,
    list: (productId: string) => ['versions', productId, 'list'] as const,
    detail: (productId: string, version: string) => ['versions', productId, 'detail', version] as const,
  },
  /** The AI narrative of one version comparison (a POST read: cached per pair, never refetched on focus). */
  diffSummary: (productId: string, from: string, to: string) => ['diff-summary', productId, from, to] as const,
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
  /** A scan started (a Major draft now exists) or finished (the draft is filled): versions + registry. The pipeline status does NOT move (only a publish does). */
  scanChanged: (qc: QueryClient, productId: string): Promise<unknown> =>
    Promise.all([qc.invalidateQueries({ queryKey: qk.versions.list(productId) }), qc.invalidateQueries({ queryKey: qk.products.all })]),
  memoryChanged: (qc: QueryClient, productId: string): Promise<unknown> => qc.invalidateQueries({ queryKey: qk.memory(productId) }),
  session: (qc: QueryClient): Promise<unknown> => qc.invalidateQueries({ queryKey: qk.session }),
};
