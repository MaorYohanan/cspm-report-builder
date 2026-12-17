import { syncNamespaceLine } from '@legacy/pod-namespace.js';
import { fillPriorityDefaults } from '@legacy/priority-defaults.js';
import { capResourceLines } from '@legacy/resource-cap.js';
import { buildRuleKey, type RuleKeyItem } from '../report/memoryMatch';
import type { BuildApi, BuildContext } from './buildApi';
import { dedupeKey, findingDedupeKey, isVpcFirewallItem, itemRuleId } from './extract';
import { classify, type ExcludedItem } from './filters';
import type { LegacyFinding } from '../report/legacy';
import {
  EMPTY_IMPORT_COUNTS,
  type ExistingFinding,
  type ImportCounts,
  type ImportInput,
  type ImportPath,
  type ImportPlan,
  type WizItem,
  type WizNode,
  type WizQueryTypeId,
  type WizResolvedSubscription,
} from './types';

/**
 * THE import pipeline (Phase 6 plan D, P1a): one function, parameterised by a profile per path. Pure: it returns an `ImportPlan` (what `applyImport` commits in ONE
 * store mutation); nothing is written, fetched or shown here. Construction of the findings is `api: BuildApi` (P1b); everything else is decided here.
 *
 * Stages (a path skips the ones its profile switches off; the numbers are the plan's):
 *   1. normalise     the options, a working copy of nothing yet (existing findings are cloned only when a stage changes them)
 *   2. built-in filter, on the RAW node          ┐ `classify` (filters.ts): both, same order, real category (decision D2)
 *   3. user rules, on the RAW node               ┘
 *   4. SECR pre-merge  of EXISTING same-title SECR findings (only when SECR nodes are imported)
 *   5. title index     of the existing findings (lower-cased title; the last of equal titles wins, like legacy)
 *   6. aggregate per type: VULN > 5 (one finding); EOL (+ inventory in bulk) (one finding); bulk only: VPC firewall >= 2 per resource, malware by name
 *   7. group the rest by rule id; per group: skip when already imported (source id, bulk only) / merge into the finding of the same title / build a new one
 *   8. post-process the CREATED findings only: priority defaults, resource cap + Reference line, `_sourceSubscription`
 * Stage 9 (memory carry-forward, smart templates) is the flow hook's (P5): it runs on the created findings before the single commit.
 *
 * The three legacy paths do NOT behave alike (plan C, decision D4: ported exactly, listed in `PROFILES`):
 *   query  one fetched type; rules + built-in; VULN > 5 and EOL are EARLY RETURNS (they never merge into an existing finding); no source-id skip, no VPC
 *          aggregation; malware routes to the malware aggregator; stamps `_ruleKey` and `_sourceSubscription`, not `_wizSourceId`.
 *   bulk   many types; EOL + inventory fold into one finding that merges into an existing "End of Life"; source-id skip (session-only dedupe: `_wizSourceId`
 *          is stripped from snapshots) before the title merge; stamps `_wizSourceId`.
 *   by-id  direct builder call per node: no filter, no rule, no dedupe, no merge, no cap; only the priority defaults. Nothing is stamped.
 */

/** What one path switches on. */
export interface ImportProfile {
  /** Stages 2 + 3: built-in filter and user rules. */
  filters: boolean;
  /** Stage 4. */
  premergeSecr: boolean;
  /** Stage 5 + the title merge of stage 7. */
  titleMerge: boolean;
  /** Skip a group whose first node id is already a `_wizSourceId` (existing or created in this run). */
  skipBySourceId: boolean;
  /** New findings get `_wizSourceId` = the first node id (the legacy bulk path does; the others never did). */
  stampSourceId: boolean;
  /** `vulnerabilityFindings` with MORE than this many nodes become one aggregate (null: never). */
  vulnAggregateOver: number | null;
  /** `endOfLifeFindings` (+ `softwareSupplyChainFindings`, BL-74) always become one aggregate; `'with-inventory'` adds `inventoryFindings` (bulk). */
  eol: 'eol-only' | 'with-inventory' | null;
  /** Bulk: the EOL aggregate merges into an existing finding titled like it. Query: it never does. */
  eolMergesIntoExisting: boolean;
  /** Bulk: VPC firewall CSPM nodes with >= 2 on one resource become one finding. */
  vpcFirewall: boolean;
  /** `malwareFindings` grouped by malware name into one aggregate each. */
  malware: boolean;
  /** Stage 8: cap the resource line, turn the Wiz link into a Reference line. */
  capResources: boolean;
  /** Stage 8: `_ruleKey` on built rule-id groups; `_sourceSubscription` on every created finding. */
  stampMemoryKeys: boolean;
}

export const PROFILES: Readonly<Record<ImportPath, ImportProfile>> = {
  query: {
    filters: true,
    premergeSecr: true,
    titleMerge: true,
    skipBySourceId: false,
    stampSourceId: false,
    vulnAggregateOver: 5,
    eol: 'eol-only',
    eolMergesIntoExisting: false,
    vpcFirewall: false,
    malware: true,
    capResources: true,
    stampMemoryKeys: true,
  },
  bulk: {
    filters: true,
    premergeSecr: true,
    titleMerge: true,
    skipBySourceId: true,
    stampSourceId: true,
    vulnAggregateOver: 5,
    eol: 'with-inventory',
    eolMergesIntoExisting: true,
    vpcFirewall: true,
    malware: true,
    capResources: true,
    stampMemoryKeys: true,
  },
  'by-id': {
    filters: false,
    premergeSecr: false,
    titleMerge: false,
    skipBySourceId: false,
    stampSourceId: false,
    vulnAggregateOver: null,
    eol: null,
    eolMergesIntoExisting: false,
    vpcFirewall: false,
    malware: false,
    capResources: false,
    stampMemoryKeys: false,
  },
};

/** What `runImport` returns: the plan `applyImport` commits, plus what the caller needs to explain the run (toasts, "all were filtered"). */
export interface ImportRunResult extends ImportPlan {
  /** The new findings, legacy-shaped (a narrower view of `ImportPlan.created`). */
  created: LegacyFinding[];
  /** Merged existing findings: the COMPLETE finding under its uid. */
  updates: Array<{ uid: string; finding: LegacyFinding }>;
  /** Nodes kept out by the built-in filter / a rule, with the reason. */
  excluded: ExcludedItem[];
  /** How many nodes survived the filters. */
  keptCount: number;
}

/** A finding the title index can point at: an existing one (cloned on first change) or one this run created. */
interface Entry {
  uid: string;
  legacy: LegacyFinding;
  clone?: LegacyFinding;
  changed: boolean;
}
type Target = { kind: 'existing'; entry: Entry } | { kind: 'created'; finding: LegacyFinding };

const nodeId = (node: WizNode): string => (typeof node.id === 'string' ? node.id : '');

/** Insertion-ordered grouping. */
function groupBy<T, K>(list: readonly T[], keyOf: (item: T, index: number) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  list.forEach((item, i) => {
    const key = keyOf(item, i);
    const bucket = out.get(key);
    if (bucket) bucket.push(item);
    else out.set(key, [item]);
  });
  return out;
}

/** Categories whose built owner is only a resource name (network exposure entity, secret resource): never the owner of a subscription. */
const OWNER_IS_RESOURCE = new Set(['NEXP', 'SECR']);
const SUBSCRIPTION_LINE = /^(Subscriptions?|Account|Cloud Account):/i;

/** The name to print: the ONE account the server resolved for the typed subscription, else the typed text. */
export function subscriptionLabel(typed: string, resolved: WizResolvedSubscription | null): string {
  const names = (resolved?.names ?? []).map((n) => n.trim()).filter(Boolean);
  return names.length === 1 ? (names[0] as string) : typed.trim();
}

/** `ImportInput.ensureSubscription`: see there. Findings that already carry a subscription / account line keep it; nothing is invented without a name. */
export function ensureSubscription(created: readonly LegacyFinding[], name: string): void {
  if (!name) return;
  for (const f of created) {
    const technical = Array.isArray(f.technical) ? f.technical : [];
    if (!technical.some((l) => typeof l === 'string' && SUBSCRIPTION_LINE.test(l))) {
      const line = 'Subscription: ' + name;
      const at = technical.findIndex((l) => typeof l === 'string' && /^Reference:/i.test(l)); // the Reference line stays the last one
      f.technical = at < 0 ? [...technical, line] : [...technical.slice(0, at), line, ...technical.slice(at)];
    }
    if (!String(f.owner ?? '').trim() || OWNER_IS_RESOURCE.has(f.category)) f.owner = name;
  }
}

export function runImport(input: ImportInput, api: BuildApi): ImportRunResult {
  const path = input.path;
  const profile = PROFILES[path];
  const ctx: BuildContext = { path, subscription: input.subscription.trim(), resolved: input.resolved };
  const counts: ImportCounts = { ...EMPTY_IMPORT_COUNTS };

  /* ---- by-id: a direct builder call, nothing else ---- */
  if (path === 'by-id') {
    const created = input.items.map((it) => api.buildSingle(it.queryType, it.node, ctx));
    fillPriorityDefaults(created);
    counts.imported = created.length;
    return { path, replaceAll: false, created, updates: [], removedUids: [], counts, seenNodes: [], excluded: [], keptCount: input.items.length };
  }

  /* ---- stages 2 + 3 ---- */
  let kept: readonly WizItem[] = input.items;
  let excluded: ExcludedItem[] = [];
  if (profile.filters) {
    const c = classify(input.items, input.rules);
    kept = c.kept;
    excluded = c.excluded;
    for (const e of excluded) {
      if (e.reason === 'builtin') counts.filteredBuiltin += 1;
      else counts.filteredRule += 1;
    }
  }
  const seenNodes = [...(input.seen ?? input.items)];

  /* ---- working state: existing findings are cloned only when something changes them ---- */
  const entries: Entry[] = input.existing.map((e: ExistingFinding) => ({ uid: e.uid, legacy: e.legacy, changed: false }));
  const removed = new Set<string>();
  const created: LegacyFinding[] = [];
  const peek = (e: Entry): LegacyFinding => e.clone ?? e.legacy;
  const touch = (e: Entry): LegacyFinding => {
    e.clone ??= structuredClone(e.legacy);
    e.changed = true;
    return e.clone;
  };
  const resolveTarget = (t: Target): LegacyFinding => (t.kind === 'created' ? t.finding : touch(t.entry));

  /* ---- stage 4: SECR pre-merge ---- */
  if (profile.premergeSecr && kept.some((i) => i.queryType === 'secretInstances')) {
    const secr = entries.filter((e) => e.legacy.category === 'SECR');
    if (secr.length > 1) {
      const before = secr.map((e) => JSON.stringify(e.legacy));
      const copies = secr.map((e) => (e.clone ??= structuredClone(e.legacy)));
      const consumed = new Set(api.premergeSecr(copies));
      secr.forEach((e, i) => {
        if (consumed.has(i)) removed.add(e.uid);
        else if (JSON.stringify(e.clone) !== before[i]) e.changed = true;
      });
    }
  }
  const live = entries.filter((e) => !removed.has(e.uid));

  /* ---- stage 5: title index and source ids ---- */
  const index = new Map<string, Target>();
  if (profile.titleMerge) for (const e of live) index.set(findingDedupeKey(peek(e)), { kind: 'existing', entry: e });
  const sourceIds = new Set<string>();
  if (profile.skipBySourceId) for (const e of live) if (typeof e.legacy._wizSourceId === 'string' && e.legacy._wizSourceId) sourceIds.add(e.legacy._wizSourceId);

  /** Appends a created finding. `sourceId`: stamp `_wizSourceId` (bulk). `titleKey`: register it in the title index so a later group of the same title merges into it. */
  const addCreated = (finding: LegacyFinding, firstNode: WizNode, opts: { sourceId: boolean; titleKey: string | null }): void => {
    created.push(finding);
    const id = nodeId(firstNode);
    if (opts.sourceId && profile.stampSourceId && id) {
      finding._wizSourceId = id;
      sourceIds.add(id);
    }
    if (opts.titleKey && profile.titleMerge) index.set(opts.titleKey, { kind: 'created', finding });
  };
  const alreadyImported = (firstNode: WizNode): boolean => {
    const id = nodeId(firstNode);
    return profile.skipBySourceId && id !== '' && sourceIds.has(id);
  };

  /* ---- stage 6a: EOL ---- */
  const byType = groupBy(kept, (i) => i.queryType);
  const takeEol = (): WizItem[] => {
    if (!profile.eol) return [];
    // BL-74: software supply chain packages (category EOLM) fold into the same one finding
    const types: WizQueryTypeId[] =
      profile.eol === 'with-inventory' ? ['endOfLifeFindings', 'inventoryFindings', 'softwareSupplyChainFindings'] : ['endOfLifeFindings', 'softwareSupplyChainFindings'];
    const out: WizItem[] = [];
    for (const qt of types) {
      const list = byType.get(qt);
      if (list) {
        out.push(...list);
        byType.delete(qt);
      }
    }
    return out;
  };
  const eolItems = takeEol();
  if (eolItems.length > 0) {
    const aggregate = api.aggregateEol(eolItems, ctx);
    const key = findingDedupeKey(aggregate.finding);
    const target = profile.eolMergesIntoExisting && key ? index.get(key) : undefined;
    if (target) {
      api.mergeEol(resolveTarget(target), aggregate, ctx);
      counts.updated += 1;
    } else {
      addCreated(aggregate.finding, eolItems[0]!.node, { sourceId: false, titleKey: profile.eolMergesIntoExisting ? key : null });
      counts.imported += 1;
      counts.consolidated += eolItems.length - 1;
    }
  }

  /* ---- stages 6b + 7: per type ---- */
  for (const [qt, typeItems] of byType) {
    let nodes: WizNode[] = typeItems.map((i) => i.node);

    // VULN > N: one aggregate (the count is taken BEFORE the duplicates are removed, like legacy)
    if (qt === 'vulnerabilityFindings' && profile.vulnAggregateOver !== null && nodes.length > profile.vulnAggregateOver) {
      const fresh = nodes.filter((n) => !alreadyImported(n));
      counts.skipped += nodes.length - fresh.length;
      if (fresh.length === 0) continue;
      addCreated(api.aggregateVuln(fresh, ctx), fresh[0]!, { sourceId: true, titleKey: null });
      counts.imported += 1;
      counts.consolidated += fresh.length - 1;
      continue;
    }

    // VPC firewall rules: 2+ on one resource become one finding, a lone one goes the normal way (after the others)
    if (profile.vpcFirewall && qt === 'configurationFindings') {
      const vpc = nodes.filter((n) => isVpcFirewallItem(n, qt));
      if (vpc.length > 0) {
        const rest = nodes.filter((n) => !isVpcFirewallItem(n, qt));
        const byResource = groupBy(vpc, (n, i) => {
          const res = n.resource;
          const name = typeof res === 'object' && res !== null && typeof (res as { name?: unknown }).name === 'string' ? (res as { name: string }).name : '';
          return name || `\u0000unknown-${i}`;
        });
        for (const resNodes of byResource.values()) {
          if (resNodes.length < 2) {
            rest.push(resNodes[0]!);
            continue;
          }
          if (alreadyImported(resNodes[0]!)) {
            counts.skipped += resNodes.length;
            continue;
          }
          addCreated(api.aggregateVpcFirewall(resNodes, ctx), resNodes[0]!, { sourceId: true, titleKey: null });
          counts.imported += 1;
          counts.consolidated += resNodes.length - 1;
        }
        nodes = rest;
        if (nodes.length === 0) continue;
      }
    }

    // malware: one aggregate per malware name (fully handled)
    if (qt === 'malwareFindings' && profile.malware) {
      const byName = groupBy(nodes, (n) => (typeof n.name === 'string' && n.name ? n.name : 'Unknown Malware'));
      for (const group of byName.values()) {
        if (alreadyImported(group[0]!)) {
          counts.skipped += group.length;
          continue;
        }
        addCreated(api.aggregateMalware(group, ctx), group[0]!, { sourceId: true, titleKey: null });
        counts.imported += 1;
        if (group.length > 1) counts.consolidated += group.length - 1;
      }
      continue;
    }

    // everything else: group by rule id (a node without one is a group of its own)
    let noRule = 0;
    const groups = groupBy(nodes, (n) => itemRuleId(n, qt) || `\u0000no-rule-${noRule++}`);
    for (const group of groups.values()) {
      const first = group[0]!;
      if (alreadyImported(first)) {
        counts.skipped += group.length;
        continue;
      }
      const key = profile.titleMerge ? dedupeKey(first, qt) : null;
      const target = key ? index.get(key) : undefined;
      if (target) {
        api.mergeIntoExisting(resolveTarget(target), qt, group, ctx);
        counts.updated += 1;
        continue;
      }
      const finding = api.buildGroup(qt, group, ctx);
      if (profile.stampMemoryKeys) {
        const ruleKey = buildRuleKey(first as RuleKeyItem, qt);
        if (ruleKey) finding._ruleKey = ruleKey;
      }
      counts.imported += 1;
      if (group.length > 1) {
        counts.consolidated += group.length - 1;
        syncNamespaceLine(finding, group, qt, false); // the builder wrote the first node's namespace only
      }
      // legacy registers the NODE's title key (not the built finding's title): a node without a title is never found again
      addCreated(finding, first, { sourceId: true, titleKey: key });
    }
  }

  /* ---- stage 8: CREATED findings only (merged / updated ones keep their priority and their resource line) ---- */
  fillPriorityDefaults(created);
  if (profile.capResources) capResourceLines(created);
  if (profile.stampMemoryKeys && ctx.subscription) {
    for (const f of created) if (!f._sourceSubscription) f._sourceSubscription = ctx.subscription;
  }
  if (input.ensureSubscription) ensureSubscription(created, subscriptionLabel(ctx.subscription, input.resolved));

  const updates = live.filter((e) => e.changed && e.clone).map((e) => ({ uid: e.uid, finding: e.clone as LegacyFinding }));
  return { path, replaceAll: false, created, updates, removedUids: [...removed], counts, seenNodes, excluded, keptCount: kept.length };
}
