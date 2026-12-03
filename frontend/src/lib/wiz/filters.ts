import { isBuiltInExcluded } from '@legacy/builtin-exclude.js';
import { firstMatchingRule, type RuleSubject } from './excludeRules';
import { itemCategory, itemNamespace, itemPaths, itemResourceName, itemTitle } from './extract';
import type { ImportPath, WizExclusion, WizItem, WizRuleInput } from './types';

/**
 * THE import filter (Phase 6, P1a; plan D stages 2 and 3; decision D2). One function decides what is kept out of an import, for every path, on the RAW node:
 *   1. the BUILT-IN filter (`@legacy/builtin-exclude.js`: unused Google default service accounts; always on, not a rule), then
 *   2. the user's ACTIVE rules, with the REAL category of the node (`issues` resolves per node). The legacy single-query DISPLAY used an empty category, so a
 *      category rule never hid a row there; D2 flags the row in both paths with the real category (the imported set is the same).
 *
 * `excludeRules.ts` is imported by this file only (`filters.guard.test.ts`): a screen or a flow that wants "is this excluded?" calls `classify` / `exclusionOf`.
 */

/** Why one node was kept out, and by which rule (the rule's `id` when it has one). */
export interface WizExclusionInfo {
  reason: WizExclusion;
  ruleId?: string;
}

export interface ExcludedItem extends WizExclusionInfo {
  item: WizItem;
}

export interface Classification {
  /** Nodes that stay in the import, in their original order. */
  kept: WizItem[];
  /** Nodes kept out, in their original order. */
  excluded: ExcludedItem[];
}

/** The rule subject of one node: every extractor the rules read. */
function subjectOf(item: WizItem): RuleSubject {
  return {
    title: itemTitle(item.node, item.queryType),
    category: itemCategory(item.node, item.queryType),
    paths: itemPaths(item.node),
    resource: itemResourceName(item.node, item.queryType),
    namespace: itemNamespace(item.node, item.queryType),
  };
}

/** Is this ONE node excluded, and why? `activeRules` must be the active rules (inactive ones are ignored here too). `null` = kept. */
export function exclusionOf(item: WizItem, activeRules: readonly WizRuleInput[]): WizExclusionInfo | null {
  if (isBuiltInExcluded(item.node, item.queryType)) return { reason: 'builtin' };
  if (activeRules.length === 0) return null;
  const rule = firstMatchingRule(activeRules, subjectOf(item));
  if (!rule) return null;
  return rule.id === undefined ? { reason: 'rule' } : { reason: 'rule', ruleId: rule.id };
}

/** Splits the nodes into kept and excluded (stage 2 + 3 of the pipeline). Never mutates its input. */
export function classify(items: readonly WizItem[], rules: readonly WizRuleInput[]): Classification {
  const active = rules.filter((r) => r.active);
  const kept: WizItem[] = [];
  const excluded: ExcludedItem[] = [];
  for (const item of items) {
    const why = exclusionOf(item, active);
    if (why === null) kept.push(item);
    else excluded.push({ item, ...why });
  }
  return { kept, excluded };
}

/* ------------------------------------------------------------------ decision D1: rules fail CLOSED */

/** The state of the rules fetch as the screens hold it (structural twin of `WizRulesState` in the import screen's ctx). */
export type RulesStateInput = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; rules: readonly WizRuleInput[] };

export type RulesGate = { ok: true; rules: readonly WizRuleInput[] } | { ok: false; reason: 'loading' | 'failed' };

/**
 * Decision D1: legacy imported UNFILTERED, silently, when the rules fetch had failed. Now a query or bulk import is BLOCKED while the rules are loading or
 * failed to load (the screen offers a retry); by-id applies no filter at all and is never blocked (it gets the rules it can: none).
 */
export function rulesGate(state: RulesStateInput, path: ImportPath = 'query'): RulesGate {
  if (path === 'by-id') return { ok: true, rules: state.status === 'ready' ? state.rules : [] };
  if (state.status === 'ready') return { ok: true, rules: state.rules };
  return { ok: false, reason: state.status };
}
