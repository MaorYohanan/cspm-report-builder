/**
 * Product Memory matching for exception carry-forward: the PURE part of the legacy
 * `static/js/src/memory-match.js` (BL-24 / BL-31). No DOM, no fetch, no React, no `api/` imports.
 * Python mirror: backend/services/memory_matching.py (same rule key, same precedence).
 *
 * Matching: the stable rule key first (entry.ruleKey === finding._ruleKey and the entry's subscription
 * agrees), (subscription, title) as the fallback. A rule-only match (the title changed) restores the
 * exception and sets `_matchedLoosely = true` (UI-only marker).
 *
 * Ported (legacy names kept): norm, buildRuleKey, memorySubscriptionsForSave, memorySubscriptionsForRemove,
 * memoryEntriesToList, applyMemoryToFindings, computeUnmatchedEntries. New: dropEntryPairs (the pure
 * "which (subscription, title) pairs does a DELETE cover" step extracted from dropMemoryEntry).
 *
 * Left to the store/ports layer (DOM / network / events / app state in the legacy file):
 *   publishUnmatchedMemory   (writes state.unmatchedMemory, dispatches the 'memory:unmatched' document event)
 *   dropMemoryEntry          (DELETE /api/products/<id>/memory/entry?reason=stale_dropped, then re-publishes;
 *                             its pair computation lives here as dropEntryPairs)
 *   snapshotMemoryEntries    (GET /api/products/<id>/memory, then a per-subscription snapshot)
 *   rollbackMemoryWrites     (re-POST or DELETE memory entries to undo a failed multi-write)
 *
 * Differences from the legacy file that cannot change an outcome: lookup tables are Maps (legacy used plain
 * objects, which would misbehave for a rule key named "constructor" or "__proto__"), and `pick` is inlined
 * over those Maps.
 */

/** Memory entry as the API returns it (GET /api/products/<id>/memory `entries` value); every field optional/nullable. */
export interface MemoryEntryLike {
  subscription?: string | null;
  title?: string | null;
  source?: string | null;
  reason?: string | null;
  rule_key?: string | null;
}

/** An entry after `memoryEntriesToList`: lower-cased, trimmed, with defaults applied. */
export interface MemoryListEntry {
  /** The API map key (`subscription::title`, lower-cased); used to track which entries matched. */
  key: string;
  subscription: string;
  title: string;
  /** 'excepted' | 'deleted' | 'temp_excepted' | 'acknowledged' (any string is carried through). */
  source: string;
  reason: string;
  /** `<queryType>|<rule id>` or null. */
  ruleKey: string | null;
}

/** The exception a restored finding gets. */
export interface RestoredException {
  active?: boolean;
  reason?: string;
  /** Set to 'acknowledge' for the 'acknowledged' memory source. */
  kind?: string;
}

/** The finding fields the matcher reads and writes (a finding may carry any other fields). */
export interface MemoryFindingLike {
  title?: string | null;
  _ruleKey?: string | null;
  exception?: RestoredException | null;
  _wasTempActioned?: boolean;
  _tempActionReason?: string;
  _matchedLoosely?: boolean;
}

/** Finding fields that name the subscriptions its memory entries live under. */
export interface MemorySubscriptionSource {
  _sourceSubscription?: unknown;
  _sourceSubscriptions?: unknown;
}

export interface ApplyMemoryResult {
  /** Findings that got a permanent exclusion restored ('excepted' / 'deleted'). */
  matched: number;
  /** Findings that got an 'acknowledged' exception restored. */
  matchedAck: number;
  /** Findings flagged `_wasTempActioned` (their temp exception is consumed once). */
  tempFlagged: number;
  /** Findings restored by a rule-only (title changed) permanent match; flagged `_matchedLoosely`. */
  loose: number;
  /** Temporary entries to DELETE (consume). */
  tempToConsume: { subscription: string; title: string }[];
  /** `key` of every entry that matched any finding (exact or by rule), restored or not. */
  matchedKeys: Set<string>;
}

export interface UnmatchedScope {
  subscription?: string | null;
  /** Single-query import only: restrict to entries whose rule key belongs to that query type. */
  queryType?: string | null;
  /** Query types that failed to fetch: their rule-keyed entries and all title-only entries are skipped. */
  failedTypes?: readonly string[] | null;
}

/** Something known to be present in the scan (fetched nodes + findings already in the report). */
export interface SeenItem {
  subscription?: string | null;
  title?: string | null;
  ruleKey?: string | null;
}

export interface UnmatchedEntry {
  subscription: string;
  title: string;
  source: string;
  reason: string;
  ruleKey: string | null;
}

/** Item of a Wiz query: only the fields that carry a rule id. */
export interface RuleKeyItem {
  sourceRules?: unknown;
  control?: unknown;
  rule?: unknown;
}

const RULE_ID_TYPES: readonly string[] = ['configurationFindings', 'hostConfigurationRuleAssessments', 'inventoryFindings'];

export function norm(s: unknown): string {
  return String(s == null ? '' : s).toLowerCase().trim();
}

/** `obj.id` for anything object-like, undefined otherwise (legacy `(x || {}).id`). */
function idOf(obj: unknown): unknown {
  if (obj != null && (typeof obj === 'object' || typeof obj === 'function')) return (obj as { id?: unknown }).id;
  return undefined;
}

/**
 * Stable rule key '<queryType>|<rule id>' (lower-cased) or null.
 * Only types with a real rule id get a key; never falls back to an instance/issue id.
 */
export function buildRuleKey(item: RuleKeyItem | null | undefined, qt: string | null | undefined): string | null {
  const type = String(qt || '').trim();
  if (!item || !type) return null;
  let rid: unknown = null;
  if (type === 'issues') {
    const rules = Array.isArray(item.sourceRules) ? (item.sourceRules as unknown[]) : [];
    const head = rules[0];
    const first = rules.length && head && typeof head === 'object' ? head : {};
    rid = idOf(first) || idOf(item.control);
  } else if (RULE_ID_TYPES.includes(type)) {
    rid = idOf(item.rule);
  }
  if (rid == null || String(rid).trim() === '') return null;
  return `${type}|${String(rid).trim()}`.toLowerCase();
}

/**
 * BL-31: subscriptions a finding's Product Memory entries are written under. A merged pipeline finding lists
 * every contributor in `_sourceSubscriptions` (one entry each); otherwise the single `_sourceSubscription`.
 * Returns [] when the finding has no source subscription (nothing can be remembered).
 */
export function memorySubscriptionsForSave(f: MemorySubscriptionSource | null | undefined): string[] {
  if (!f) return [];
  const out: string[] = [];
  const list: unknown[] = Array.isArray(f._sourceSubscriptions) ? (f._sourceSubscriptions as unknown[]) : [];
  for (const s of list) {
    if (typeof s === 'string' && s && !out.includes(s)) out.push(s);
  }
  if (!out.length && typeof f._sourceSubscription === 'string' && f._sourceSubscription) out.push(f._sourceSubscription);
  return out;
}

/** Same as the save list plus the single `_sourceSubscription` (clears legacy comma-joined entries too). */
export function memorySubscriptionsForRemove(f: MemorySubscriptionSource | null | undefined): string[] {
  const out = memorySubscriptionsForSave(f);
  if (f && typeof f._sourceSubscription === 'string' && f._sourceSubscription && !out.includes(f._sourceSubscription)) {
    out.push(f._sourceSubscription);
  }
  return out;
}

/** GET /memory response `entries` (key -> entry) to an array of entries with normalised fields. */
export function memoryEntriesToList(entriesObj: Readonly<Record<string, MemoryEntryLike | null>> | null | undefined): MemoryListEntry[] {
  const obj = entriesObj || {};
  return Object.keys(obj).map((key) => {
    const e = obj[key] || {};
    let sub = e.subscription;
    let title = e.title;
    if (sub == null || title == null) {
      const i = key.indexOf('::');
      sub = i >= 0 ? key.slice(0, i) : '';
      title = i >= 0 ? key.slice(i + 2) : key;
    }
    return {
      key,
      subscription: norm(sub),
      title: norm(title),
      source: e.source || 'excepted',
      reason: e.reason || '',
      ruleKey: norm(e.rule_key) || null,
    };
  });
}

/** Per-finding match candidates: exact (subscription, title) entry and first rule-only entry, by source. */
interface Candidates {
  exact: Map<string, MemoryListEntry>;
  byRule: Map<string, MemoryListEntry>;
}

function pick(res: Candidates, sources: readonly string[]): { entry: MemoryListEntry; loose: boolean } | null {
  for (const s of sources) {
    const exact = res.exact.get(s);
    if (exact) return { entry: exact, loose: false };
    const byRule = res.byRule.get(s);
    if (byRule) return { entry: byRule, loose: true };
  }
  return null;
}

/**
 * Apply remembered entries to freshly imported findings (MUTATES the findings, like the legacy function).
 *
 * @param findings      newly imported findings (title, _ruleKey?, exception?)
 * @param entryList     from memoryEntriesToList()
 * @param subscription  the subscription the import ran for
 */
export function applyMemoryToFindings(
  findings: readonly (MemoryFindingLike | null | undefined)[] | null | undefined,
  entryList: readonly MemoryListEntry[],
  subscription: string | null | undefined,
): ApplyMemoryResult {
  const sub = norm(subscription);
  const byKey = new Map<string, MemoryListEntry>();
  const byRule = new Map<string, MemoryListEntry[]>();
  for (const e of entryList) {
    byKey.set(`${e.subscription}::${e.title}`, e);
    if (e.ruleKey) {
      const list = byRule.get(e.ruleKey);
      if (list) list.push(e);
      else byRule.set(e.ruleKey, [e]);
    }
  }

  const out: ApplyMemoryResult = { matched: 0, matchedAck: 0, tempFlagged: 0, loose: 0, tempToConsume: [], matchedKeys: new Set() };
  for (const f of findings || []) {
    if (!f || !f.title) continue;
    const title = norm(f.title);
    const rk = norm(f._ruleKey);
    const res: Candidates = { exact: new Map(), byRule: new Map() };
    const matched: MemoryListEntry[] = [];
    const ex = byKey.get(`${sub}::${title}`);
    if (ex) {
      res.exact.set(ex.source, ex);
      matched.push(ex);
    }
    const ruleEntries = rk ? byRule.get(rk) : undefined;
    if (ruleEntries) {
      for (const e of ruleEntries) {
        if (e.subscription !== sub) continue;
        if (!res.byRule.has(e.source)) res.byRule.set(e.source, e);
        if (!matched.includes(e)) matched.push(e);
      }
    }
    for (const e of matched) out.matchedKeys.add(e.key);
    if (!matched.length) continue;

    let loose = false;
    // BL-12: a temp exception was for the previous report only. The finding stays ACTIVE (counts toward risk),
    // gets a UI-only reminder flag, and the temp entry is consumed once (skipped when already flagged, so a
    // repeated call never fires a second DELETE).
    const temp = pick(res, ['temp_excepted']);
    if (temp && !f._wasTempActioned) {
      f._wasTempActioned = true;
      f._tempActionReason = 'excepted';
      out.tempFlagged++;
      // A rule-only temp match does NOT set the loose flag: the finding stays active and the loose banner
      // claims an exception was restored.
      for (const e of matched) {
        if (e.source === 'temp_excepted') out.tempToConsume.push({ subscription: e.subscription, title: e.title });
      }
    }
    // Permanent kinds. 'deleted' restores as an exclusion (visible, never dropped); the server drops a finding
    // only on an EXACT deleted match and restores a rule-only deleted match the same way, flagged loose.
    const perm = pick(res, ['excepted', 'deleted', 'acknowledged']);
    if (perm && !(f.exception && f.exception.active)) {
      const exception: RestoredException = { active: true, reason: perm.entry.reason || '' };
      f.exception = exception;
      // BL-23: 'acknowledged' memory source -> kind 'acknowledge' (hidden from the PDF).
      if (perm.entry.source === 'acknowledged') {
        exception.kind = 'acknowledge';
        out.matchedAck++;
      } else out.matched++;
      loose = loose || perm.loose;
    }
    if (loose) {
      f._matchedLoosely = true;
      out.loose++;
    }
  }
  return out;
}

/**
 * Remembered entries in scope that matched no finding this scan.
 *
 * @param entryList    from memoryEntriesToList()
 * @param matchedKeys  keys matched by applyMemoryToFindings
 * @param scope        `subscription` is required (empty -> []); `queryType` (single-query import) keeps only
 *                     entries whose rule key belongs to that type (title-only entries are skipped);
 *                     `failedTypes` skips rule-keyed entries of failed types and all title-only entries.
 * @param seen         everything known to be present in the scan that was not necessarily imported
 *                     (fetched nodes + findings already in the report), so it must not be reported as stale.
 */
export function computeUnmatchedEntries(
  entryList: readonly MemoryListEntry[],
  matchedKeys: ReadonlySet<string> | null | undefined,
  scope: UnmatchedScope | null | undefined,
  seen?: readonly SeenItem[] | null,
): UnmatchedEntry[] {
  const scopeSub = norm(scope && scope.subscription);
  const qt = scope && scope.queryType ? String(scope.queryType).toLowerCase() : '';
  // Query types that failed / were not fetched: absence of their findings proves nothing.
  const failed = ((scope && scope.failedTypes) || []).map((t) => String(t).toLowerCase().trim());
  const seenList = (seen || []).map((s) => ({ subscription: norm(s.subscription), title: norm(s.title), ruleKey: norm(s.ruleKey) }));
  if (!scopeSub) return [];
  return entryList
    .filter((e) => {
      if (matchedKeys && matchedKeys.has(e.key)) return false;
      if (e.subscription !== scopeSub) return false;
      if (qt && !(e.ruleKey && e.ruleKey.indexOf(`${qt}|`) === 0)) return false;
      if (failed.length) {
        // Title-only entries cannot be attributed to a type, so skip them when any type failed.
        if (!e.ruleKey) return false;
        if (failed.includes(e.ruleKey.split('|')[0] ?? '')) return false;
      }
      const present = seenList.some((s) => {
        if (s.subscription && s.subscription !== e.subscription) return false;
        if (s.title && s.title === e.title) return true;
        return !!(e.ruleKey && s.ruleKey && s.ruleKey === e.ruleKey);
      });
      return !present;
    })
    .map((e) => ({ subscription: e.subscription, title: e.title, source: e.source, reason: e.reason, ruleKey: e.ruleKey }));
}

/** An unmatched row as the stale-entry drop receives it (a collapsed row may cover several pairs). */
export interface DropEntryLike {
  subscription?: string | null;
  title?: string | null;
  subscriptions?: readonly (string | null | undefined)[] | null;
  entries?: readonly { subscription?: string | null; title?: string | null }[] | null;
  ruleKey?: string | null;
}

/**
 * BL-31: the exact (subscription, title) pairs a stale-entry drop must DELETE. A collapsed row of one merged
 * finding lists every pair it covers (titles can differ per subscription); otherwise one pair per subscription.
 * Pure extraction of the pair computation inside the legacy `dropMemoryEntry`.
 */
export function dropEntryPairs(entry: DropEntryLike): { subscription: string | null | undefined; title: string | null | undefined }[] {
  if (Array.isArray(entry.entries) && entry.entries.length) {
    return entry.entries.map((p) => ({ subscription: p.subscription, title: p.title }));
  }
  const subs = Array.isArray(entry.subscriptions) && entry.subscriptions.length ? entry.subscriptions : [entry.subscription];
  return subs.map((subscription) => ({ subscription, title: entry.title }));
}
