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
  /** Duplicate findings of one product's saved snapshot (an AI call: cached per product + confirmation, never refetched on focus by the hook). */
  duplicates: (productId: string, confirmed = false) => ['duplicates', productId, confirmed] as const,
  /** Every cached duplicate analysis of one product. */
  duplicatesOf: (productId: string) => ['duplicates', productId] as const,
  exceptions: ['exceptions'] as const,
  memory: (productId: string) => ['memory', productId] as const,
  audit: (query: AuditLogQuery) => ['audit-log', query] as const,
  /** Every cached audit-log query (any filter / page). */
  auditAll: ['audit-log'] as const,
  /** The ACTIVE organisation templates (the findings template dropdown). */
  templates: ['templates', 'active'] as const,
  /** Phase 4 domains. */
  excludeRules: ['exclude-rules'] as const,
  users: ['users'] as const,
  /** The management list of organisation templates (admin; active and inactive). */
  adminTemplates: ['templates', 'admin'] as const,
  /** The aggregate behind Governance > Memory (one product list + one memory read per product). Each product's own read is `memory(productId)`. */
  memoryAll: ['memory-all'] as const,
  /** The newest `system.backup` audit event (a filtered audit read, page size 1). */
  lastBackup: ['last-backup'] as const,
  /** Wiz import (Phase 6): the connection check and the cloud-account list. Fetch / import POSTs are mutations, not cached queries. */
  wiz: {
    all: ['wiz'] as const,
    status: ['wiz', 'status'] as const,
    subscriptions: ['wiz', 'subscriptions'] as const,
  },
  library: {
    all: ['library'] as const,
    states: ['library', 'states'] as const,
    outputs: ['library', 'outputs'] as const,
  },
};

/**
 * What a write makes stale. Call the matching function in `onSuccess` of the mutation (src/data README: one line per action).
 *  - a product change moves the registry, the pipeline status / overdue badge and (on delete) exceptions + memory
 *  - a version save / publish / delete moves the versions list, the product's latest version, the pipeline (publish), exceptions (publish) and the cached duplicate analysis
 *  - a memory write moves that product's memory and the cross-product aggregate (governance memory)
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
    return Promise.all([
      qc.invalidateQueries({ queryKey: qk.products.all }),
      qc.invalidateQueries({ queryKey: qk.pipeline }),
      qc.invalidateQueries({ queryKey: qk.exceptions }),
      qc.invalidateQueries({ queryKey: qk.memoryAll }),
    ]);
  },
  versionChanged: (qc: QueryClient, productId: string): Promise<unknown> =>
    Promise.all([
      qc.invalidateQueries({ queryKey: qk.versions.list(productId) }),
      qc.invalidateQueries({ queryKey: qk.products.all }),
      qc.invalidateQueries({ queryKey: qk.pipeline }),
      qc.invalidateQueries({ queryKey: qk.exceptions }),
      qc.invalidateQueries({ queryKey: qk.duplicatesOf(productId) }),
    ]),
  /** A scan started (a Major draft now exists) or finished (the draft is filled): versions + registry. The pipeline status does NOT move (only a publish does). */
  scanChanged: (qc: QueryClient, productId: string): Promise<unknown> =>
    Promise.all([
      qc.invalidateQueries({ queryKey: qk.versions.list(productId) }),
      qc.invalidateQueries({ queryKey: qk.products.all }),
      qc.invalidateQueries({ queryKey: qk.duplicatesOf(productId) }),
    ]),
  memoryChanged: (qc: QueryClient, productId: string): Promise<unknown> =>
    Promise.all([qc.invalidateQueries({ queryKey: qk.memory(productId) }), qc.invalidateQueries({ queryKey: qk.memoryAll })]),
  /** An exclude-rule write (create / update / toggle / delete): the list and the audit log (`exclude_rule.*` events). */
  ruleChanged: (qc: QueryClient): Promise<unknown> => Promise.all([qc.invalidateQueries({ queryKey: qk.excludeRules }), qc.invalidateQueries({ queryKey: qk.auditAll })]),
  /** A user write: the list, and the audit log (create, delete and role change are audited). */
  userChanged: (qc: QueryClient): Promise<unknown> => Promise.all([qc.invalidateQueries({ queryKey: qk.users }), qc.invalidateQueries({ queryKey: qk.auditAll })]),
  /** A template write: the admin list AND the active list the findings dropdown reads, and the audit log (`template.*` events). */
  templateChanged: (qc: QueryClient): Promise<unknown> =>
    Promise.all([qc.invalidateQueries({ queryKey: qk.adminTemplates }), qc.invalidateQueries({ queryKey: qk.templates }), qc.invalidateQueries({ queryKey: qk.auditAll })]),
  /** The user asked to re-check Wiz ("retry" on the connection banner, a reconnected session): the status and the account list are stale. Fetching findings changes nothing cached. */
  wizConnection: (qc: QueryClient): Promise<unknown> => qc.invalidateQueries({ queryKey: qk.wiz.all }),
  /** A saved state / output was uploaded or deleted (no audit event). */
  libraryChanged: (qc: QueryClient): Promise<unknown> => qc.invalidateQueries({ queryKey: qk.library.all }),
  /** A backup was downloaded: it writes a `system.backup` audit event. */
  backupTaken: (qc: QueryClient): Promise<unknown> => Promise.all([qc.invalidateQueries({ queryKey: qk.lastBackup }), qc.invalidateQueries({ queryKey: qk.auditAll })]),
  /** A restore replaces EVERY table: nothing cached is trustworthy (the session too: the user table was replaced). */
  restored: (qc: QueryClient): Promise<unknown> => qc.invalidateQueries(),
  session: (qc: QueryClient): Promise<unknown> => qc.invalidateQueries({ queryKey: qk.session }),
  /** The own password was changed / added: `has_password` of /api/me, and the audit log (`user.password_change`); an admin's user list shows the flag too. */
  myPasswordChanged: (qc: QueryClient): Promise<unknown> =>
    Promise.all([qc.invalidateQueries({ queryKey: qk.session }), qc.invalidateQueries({ queryKey: qk.users }), qc.invalidateQueries({ queryKey: qk.auditAll })]),
};
