import { RULE_FIELD_BY_TYPE } from '../../../api/adapters';
import type { FilterRuleLive } from '../../../api/domain';
import type { DataResult } from '../../../data/result';
import type { WizRuleInput, WizRuleType } from '../../../lib/wiz/types';
import type { WizRulesState } from './ctx';

/**
 * The exclude rules as the import library reads them. The UI keeps the stored type names (`title+path`), the library the API field names (`title_path`): this is the
 * one place that converts (a pair rule's second pattern already sits in `path` | `resource` | `namespace`, see `api/adapters` `adaptExcludeRule`).
 * NOTE: `FilterRuleLive` is NOT assignable to `WizRuleInput` as the Foundation comment claims; always go through here.
 */
export function toWizRule(rule: FilterRuleLive): WizRuleInput {
  return {
    id: rule.id,
    type: RULE_FIELD_BY_TYPE[rule.type] as WizRuleType,
    operator: rule.operator,
    pattern: rule.pattern,
    path: rule.path,
    resource: rule.resource,
    namespace: rule.namespace,
    seconds: rule.seconds,
    active: rule.active,
    malformed: rule.malformed,
  };
}

/**
 * The rules fetch as the import gate sees it (decision D1): `loading` and `failed` block a query / bulk import. `rules` is the converted list (memoise it on the
 * fetched rows so its identity is stable); a refetch that failed while the earlier list is still held reads as READY (the rules of the last good answer).
 */
export function rulesStateOf(rules: readonly WizRuleInput[] | undefined, status: DataResult<unknown>['status'], retry: () => void): WizRulesState {
  if (rules !== undefined) return { status: 'ready', rules };
  return status === 'error' ? { status: 'failed', retry } : { status: 'loading' };
}
