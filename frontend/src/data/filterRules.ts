import { useCallback, useMemo, useState } from 'react';
import { adaptExcludeRule, adaptExcludeRules, isExtendedSeconds, ruleInputToRaw } from '../api/adapters';
import { pickByMode, useDataMode } from '../api/dataMode';
import type { FilterRuleInput, FilterRuleLive } from '../api/domain';
import { createExcludeRule, deleteExcludeRule, listExcludeRules, updateExcludeRule } from '../api/endpoints';
import { errorMessageKey } from '../api/errorMessages';
import { ApiError, isApiError } from '../api/errors';
import { useApiClient, useApiMutation, useApiQuery } from '../api/queryClient';
import { invalidate, qk } from '../api/queryKeys';
import type { DuplicateRuleBody, ExcludeRulesResponse } from '../api/types';
import type { MessageKey } from '../i18n';
import { FILTER_RULES, TODAY } from '../mocks';
import { useScreenState } from '../screens/_lib';
import { findDuplicate, ruleProblem, validateDraft } from '../screens/governance/_parts/rules';
import { fromQuery, readyResult, type DataResult } from './result';
import { runThrottled, toBulkOutcome, type BulkOutcome, type ThrottleOptions } from './throttle';

/**
 * FILTER RULES domain (Governance > Filter rules): the exclude rules applied to Wiz imports and pipeline scans.
 * `GET /api/wizi/exclude-rules` (viewer) returns ALL rules in one answer; every write needs `editor`.
 *
 * Writes reject with an `ApiError` carrying a machine `code` and the FORM field (`type | operator | pattern`):
 *   409 `duplicate`           the same type + match + pattern exists (active or not): `duplicateRuleId(e)` is its id (offer "enable existing")
 *   400 `regex_unsafe`        the SERVER's regex validator said no (also when only TOGGLING an existing unsafe rule on)
 *   400 `pattern_empty` | `pattern_too_long` | `pair_malformed` | `rule_bad_field` | `rule_bad_operator`
 * `ruleFieldErrors(e, isPair)` turns that into catalogue keys per form field for the Drawer. The client-side `validateDraft` /
 * `regexProblem` pre-check stays the first line; the server validator is authoritative.
 */
export interface FilterRulesActions {
  /** Create (editor). The returned rule is the stored one. */
  create: (input: FilterRuleInput) => Promise<FilterRuleLive>;
  /** Update the whole rule (PUT with every field). */
  update: (id: string, input: FilterRuleInput) => Promise<FilterRuleLive>;
  /** Toggle only `active` (PUT `{active}`; the merged rule is re-validated, so an unsafe regex rule cannot be switched on: 400 `regex_unsafe`). Optimistic in live mode, rolled back on failure. */
  setActive: (id: string, active: boolean) => Promise<FilterRuleLive>;
  remove: (id: string) => Promise<void>;
  /** Bulk toggle: single PUTs through the throttled queue (see ./throttle.ts). A refused rule is in `failed`, a 429 ends the run (`stopped`, `remaining`). */
  setActiveMany: (ids: readonly string[], active: boolean, options?: ThrottleOptions) => Promise<BulkOutcome<string>>;
}

export type FilterRulesData = DataResult<FilterRuleLive[]> & { actions: FilterRulesActions };

/* ------------------------------------------------------------------ errors for the form */
export type RuleFormField = 'type' | 'operator' | 'pattern' | 'second';
export type RuleFieldErrors = Partial<Record<RuleFormField, MessageKey>>;

/**
 * A failed write -> the message to show under each form field, or null when the failure is not about a field (403, 429, network ...: toast it with
 * `messageKeyOf`). `pair`: the server does not say WHICH of the two patterns of a pair rule is wrong, so a pattern-level problem is shown under both,
 * and a too-long pair (both patterns share one 500-character column) under the second.
 */
export function ruleFieldErrors(e: unknown, pair: boolean): RuleFieldErrors | null {
  if (!isApiError(e) || !e.field) return null;
  const message = errorMessageKey(e);
  if (e.field === 'type' || e.field === 'operator') return { [e.field]: message };
  if (e.field !== 'pattern') return null;
  if (!pair) return { pattern: message };
  return e.code === 'pattern_too_long' ? { second: message } : { pattern: message, second: message };
}

/** The id (as in the list) of the rule a 409 `duplicate` answered with, or null. */
export function duplicateRuleId(e: unknown): string | null {
  if (!isApiError(e) || e.code !== 'duplicate') return null;
  const rule = (e.body as Partial<DuplicateRuleBody> | null | undefined)?.rule;
  return rule && typeof rule === 'object' && 'id' in rule ? String(rule.id) : null;
}

/* ------------------------------------------------------------------ mock implementation (the fixtures, kept in the hook) */
function mockError(status: number, code: string, field: string, body?: unknown): ApiError {
  return new ApiError({ status, kind: status === 409 ? 'conflict' : 'validation', message: code, code, field, ...(body === undefined ? {} : { body }) });
}

/** The same checks the server makes, so the review states behave like the real thing. */
function mockCheck(rules: readonly FilterRuleLive[], input: FilterRuleInput, ignoreId?: string): void {
  const problems = validateDraft(input);
  const all = [problems.pattern, problems.second, ...problems.values];
  if (all.includes('empty')) throw mockError(400, 'pattern_empty', 'pattern');
  if (problems.second === 'tooManyValues') throw mockError(400, 'pair_malformed', 'pattern');
  if (all.includes('tooLong') || all.includes('pairTooLong')) throw mockError(400, 'pattern_too_long', 'pattern');
  if (all.some((p) => p !== null)) throw mockError(400, 'regex_unsafe', 'pattern');
  const dup = findDuplicate(rules, input, ignoreId);
  if (dup) throw mockError(409, 'duplicate', 'pattern', { error: 'duplicate', rule: { id: dup.id } });
}

function applyInput(base: Pick<FilterRuleLive, 'id' | 'createdAt'>, input: FilterRuleInput): FilterRuleLive {
  const pattern = input.pattern.trim();
  const seconds = input.seconds.map((s) => ({ operator: s.operator, value: s.value.trim() }));
  const key = input.type === 'title+path' ? 'path' : input.type === 'title+resource' ? 'resource' : input.type === 'title+namespace' ? 'namespace' : null;
  return {
    ...base,
    type: input.type,
    operator: input.operator,
    pattern,
    ...(key ? { [key]: seconds[0]?.value ?? '' } : {}),
    ...(key && isExtendedSeconds(seconds, input.operator) ? { seconds } : {}),
    active: input.active,
  };
}

function useMockFilterRules(): FilterRulesData {
  const { state } = useScreenState();
  const [rules, setRules] = useState<FilterRuleLive[]>(() => (state === 'empty' ? [] : [...FILTER_RULES]));
  const [serial, setSerial] = useState(100);

  const create = useCallback(
    (input: FilterRuleInput) => {
      try {
        mockCheck(rules, input);
      } catch (e) {
        return Promise.reject(e as Error);
      }
      const rule = applyInput({ id: `rule-${String(serial).padStart(3, '0')}`, createdAt: TODAY }, input);
      setSerial((n) => n + 1);
      setRules((prev) => [...prev, rule]);
      return Promise.resolve(rule);
    },
    [rules, serial],
  );
  const update = useCallback(
    (id: string, input: FilterRuleInput) => {
      const existing = rules.find((r) => r.id === id);
      if (!existing) return Promise.reject(new ApiError({ status: 404, kind: 'notFound', message: 'Rule not found' }));
      try {
        mockCheck(rules, input, id);
      } catch (e) {
        return Promise.reject(e as Error);
      }
      const rule = applyInput(existing, input);
      setRules((prev) => prev.map((r) => (r.id === id ? rule : r)));
      return Promise.resolve(rule);
    },
    [rules],
  );
  const setActive = useCallback(
    (id: string, active: boolean) => {
      const existing = rules.find((r) => r.id === id);
      if (!existing) return Promise.reject(new ApiError({ status: 404, kind: 'notFound', message: 'Rule not found' }));
      if (active && ruleProblem(existing) !== null) return Promise.reject(mockError(400, 'regex_unsafe', 'pattern'));
      const rule = { ...existing, active };
      setRules((prev) => prev.map((r) => (r.id === id ? rule : r)));
      return Promise.resolve(rule);
    },
    [rules],
  );
  const remove = useCallback((id: string) => {
    setRules((prev) => prev.filter((r) => r.id !== id));
    return Promise.resolve();
  }, []);
  const setActiveMany = useCallback(
    async (ids: readonly string[], active: boolean) => toBulkOutcome(await runThrottled(ids, (id) => setActive(id, active), { gapMs: 0 })),
    [setActive],
  );
  const actions = useMemo<FilterRulesActions>(() => ({ create, update, setActive, remove, setActiveMany }), [create, update, setActive, remove, setActiveMany]);
  return { ...readyResult(rules), actions };
}

/* ------------------------------------------------------------------ live implementation (react-query) */
function useLiveFilterRules(enabled: boolean): FilterRulesData {
  const qc = useApiClient();
  const query = useApiQuery({ queryKey: qk.excludeRules, queryFn: ({ signal }) => listExcludeRules(signal), enabled });
  const raw = query.data;
  const rows = useMemo(() => (raw ? adaptExcludeRules(raw.rules) : undefined), [raw]);

  const createMutation = useApiMutation({ mutationFn: (input: FilterRuleInput) => createExcludeRule(ruleInputToRaw(input)), onSuccess: () => invalidate.ruleChanged(qc) });
  const updateMutation = useApiMutation({ mutationFn: ({ id, input }: { id: string; input: FilterRuleInput }) => updateExcludeRule(id, ruleInputToRaw(input)), onSuccess: () => invalidate.ruleChanged(qc) });
  const removeMutation = useApiMutation({ mutationFn: (id: string) => deleteExcludeRule(id), onSuccess: () => invalidate.ruleChanged(qc) });
  const { mutateAsync: create } = createMutation;
  const { mutateAsync: update } = updateMutation;
  const { mutateAsync: remove } = removeMutation;

  const actions = useMemo<FilterRulesActions>(() => {
    /** Writes `active` into the cached list (the optimistic flip, and the incremental update of a bulk run). */
    const patchCached = (id: string, active: boolean): void => {
      qc.setQueryData<ExcludeRulesResponse>(qk.excludeRules, (prev) => (prev ? { ...prev, rules: prev.rules.map((r) => (String(r.id) === id ? { ...r, active } : r)) } : prev));
    };
    const wasActive = (id: string): boolean | undefined => qc.getQueryData<ExcludeRulesResponse>(qk.excludeRules)?.rules.find((r) => String(r.id) === id)?.active;
    const toggle = async (id: string, active: boolean): Promise<FilterRuleLive> => {
      const res = await updateExcludeRule(id, { active });
      return adaptExcludeRule(res.rule);
    };
    return {
      create: async (input) => adaptExcludeRule((await create(input)).rule),
      update: async (id, input) => adaptExcludeRule((await update({ id, input })).rule),
      setActive: async (id, active) => {
        const before = wasActive(id);
        patchCached(id, active);
        try {
          const rule = await toggle(id, active);
          await invalidate.ruleChanged(qc);
          return rule;
        } catch (e) {
          if (before !== undefined) patchCached(id, before);
          throw e;
        }
      },
      remove: async (id) => void (await remove(id)),
      setActiveMany: async (ids, active, options) => {
        const result = await runThrottled(
          ids,
          async (id) => {
            const rule = await toggle(id, active);
            patchCached(id, active);
            return rule;
          },
          options,
        );
        await invalidate.ruleChanged(qc); // whatever happened, the server's list is the truth now
        return toBulkOutcome(result);
      },
    };
  }, [qc, create, update, remove]);
  return { ...fromQuery({ ...query, data: rows }), actions };
}

/** The exclude rules of the Wiz import filter. */
export function useFilterRules(): FilterRulesData {
  const mode = useDataMode();
  const mock = useMockFilterRules();
  const live = useLiveFilterRules(mode === 'live');
  return pickByMode(mode, mock, live);
}
