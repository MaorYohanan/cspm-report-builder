/**
 * Product Memory model, mirrored from the backend (no invented fields).
 *
 * Stored source (ck_memory_source in backend/models.py `ProductMemoryEntry`, `_MEMORY_SOURCES` in
 * backend/routes/products.py line 30) -> UI kind:
 *   excepted      -> exclude      the finding STAYS in the PDF with an exception banner (legacy "exclude")
 *   acknowledged  -> acknowledge  the finding is hidden from the PDF (BL-23)
 *   deleted       -> dropped      the finding was removed from the report; silently dropped on the next import
 *   temp_excepted -> temporary    excepted until the next version is published, then consumed and removed
 * The audit action each source produces is `_MEMORY_AUDIT_ACTIONS` (products.py line 807).
 *
 * Stored columns: product_id, subscription, title (lower-cased, stripped), reason (<= 1000), source, rule_key
 * (BL-24 "<queryType>|<rule id>", nullable), consumed_at (never returned: consumed rows are deleted).
 * There is NO status / last seen / created-by / loose-match per entry (decision 3b). "Loose match" is a per-finding,
 * UI-only marker (`_matchedLoosely`), not an entry property.
 */
export const MEMORY_SOURCES = ['excepted', 'acknowledged', 'deleted', 'temp_excepted'] as const;
export type MemorySource = (typeof MEMORY_SOURCES)[number];

export const MEMORY_KINDS = ['exclude', 'acknowledge', 'dropped', 'temporary'] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export const MEMORY_KIND_BY_SOURCE: Readonly<Record<MemorySource, MemoryKind>> = {
  excepted: 'exclude',
  acknowledged: 'acknowledge',
  deleted: 'dropped',
  temp_excepted: 'temporary',
};

export const MEMORY_SOURCE_BY_KIND: Readonly<Record<MemoryKind, MemorySource>> = {
  exclude: 'excepted',
  acknowledge: 'acknowledged',
  dropped: 'deleted',
  temporary: 'temp_excepted',
};

export const memoryKind = (source: MemorySource): MemoryKind => MEMORY_KIND_BY_SOURCE[source];

/** Audit action written when an entry of this source is created (never for re-sends of the same entry). */
export const MEMORY_AUDIT_ACTION_BY_SOURCE = {
  deleted: 'finding.delete',
  excepted: 'exception.add',
  temp_excepted: 'exception.temporary',
  acknowledged: 'exception.acknowledge',
} as const satisfies Record<MemorySource, string>;

/** Backend limits (products.py lines 25-29). */
export const MEMORY_LIMITS = { maxEntriesPerProduct: 2000, subscriptionMax: 200, titleMax: 500, reasonMax: 1000, ruleKeyMax: 300 } as const;

/** The stored entry key: `subscription::title`, both lower-cased and stripped (`_memory_key`). */
export const memoryEntryKey = (subscription: string, title: string): string => `${subscription.toLowerCase().trim()}::${title.toLowerCase().trim()}`;
