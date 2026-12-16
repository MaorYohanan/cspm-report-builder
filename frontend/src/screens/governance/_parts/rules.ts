import { isExtendedSeconds, serialisePair } from '../../../api/adapters';
import { MAX_PAIR_PATTERN_LEN, MAX_RULE_VALUES, type Finding, type FilterRule, type RuleOperator, type RuleType, type RuleValue, type StoredRuleType } from '../../../mocks';
import { MAX_PATTERN_LEN, regexProblem, type RegexProblem } from './regexSafety';

export const PAIR_TYPES: readonly RuleType[] = ['title+path', 'title+resource', 'title+namespace'];
export type SecondKey = 'path' | 'resource' | 'namespace';

export const isPair = (type: StoredRuleType): boolean => (PAIR_TYPES as readonly StoredRuleType[]).includes(type);
export const isLegacyPath = (type: StoredRuleType): boolean => type === 'path';
export const secondKeyOf = (type: StoredRuleType): SecondKey | null => (type === 'title+path' ? 'path' : type === 'title+resource' ? 'resource' : type === 'title+namespace' ? 'namespace' : null);

/** The FIRST second pattern of a pair rule (path / resource / namespace): what the list search and the legacy single-value shape read. */
export function secondOf(rule: Pick<FilterRule, 'type' | 'path' | 'resource' | 'namespace'>): string {
  const key = secondKeyOf(rule.type);
  return key ? (rule[key] ?? '') : '';
}

/** EVERY second value of a pair rule with the method it is tested with (a legacy single value uses the rule's own method); empty for other rule types. */
export function secondValuesOf(rule: Pick<FilterRule, 'type' | 'operator' | 'path' | 'resource' | 'namespace' | 'seconds'>): RuleValue[] {
  if (!isPair(rule.type)) return [];
  return rule.seconds?.length ? rule.seconds.map((s) => ({ ...s })) : [{ operator: rule.operator, value: secondOf(rule) }];
}

/** The editable shape of a rule (what the drawer form holds): only what the backend stores. */
export interface RuleDraft {
  type: StoredRuleType;
  operator: RuleOperator;
  pattern: string;
  /** Pair types only: the second values (path / resource / namespace), each with its OWN method. A finding matches when ANY one matches. */
  seconds: RuleValue[];
  active: boolean;
}

export const EMPTY_DRAFT: RuleDraft = { type: 'title', operator: 'contains', pattern: '', seconds: [], active: true };

export function draftOf(rule: FilterRule): RuleDraft {
  return { type: rule.type, operator: rule.operator, pattern: rule.pattern, seconds: secondValuesOf(rule), active: rule.active };
}

export function ruleFromDraft(draft: RuleDraft, base: Pick<FilterRule, 'id' | 'createdAt'>): FilterRule {
  const key = secondKeyOf(draft.type);
  return {
    ...base,
    type: draft.type,
    operator: draft.operator,
    pattern: draft.pattern.trim(),
    // `path | resource | namespace` is always the first value; `seconds` only when the rule is not the legacy single value on its own method (see `serialisePair`).
    ...(key ? { [key]: (draft.seconds[0]?.value ?? '').trim() } : {}),
    ...(key && isExtendedSeconds(draft.seconds, draft.operator) ? { seconds: draft.seconds.map((s) => ({ operator: s.operator, value: s.value.trim() })) } : {}),
    active: draft.active,
  };
}

/**
 * `pairTooLong`: a pair rule is stored as ONE JSON text `{"title": ..., "<second>": ...}` of at most 4000 characters (each single pattern stays at 500).
 * `tooManyValues`: more than 20 second values.
 */
export type FieldProblem = RegexProblem | 'pairTooLong' | 'tooManyValues' | null;
export interface DraftErrors {
  pattern: FieldProblem;
  /** The list as a whole (none, too many, too long); the problem of one value is in `values[i]`. */
  second: FieldProblem;
  /** One entry per second value (pair rules; empty otherwise). */
  values: FieldProblem[];
}

function patternProblem(operator: RuleOperator, value: string): FieldProblem {
  const v = value.trim();
  if (!v) return 'empty';
  if (v.length > MAX_PATTERN_LEN) return 'tooLong';
  return operator === 'regex' ? regexProblem(v) : null;
}

/** The text the server stores and length-checks for a pair rule (4000; a plain rule is its pattern, 500). */
export const pairPatternText = (draft: Pick<RuleDraft, 'type' | 'operator' | 'pattern' | 'seconds'>): string => {
  const key = secondKeyOf(draft.type);
  return key ? serialisePair(key, draft.pattern.trim(), draft.seconds, draft.operator) : draft.pattern.trim();
};

export function validateDraft(draft: RuleDraft): DraftErrors {
  const pair = isPair(draft.type);
  const errors: DraftErrors = { pattern: patternProblem(draft.operator, draft.pattern), second: null, values: pair ? draft.seconds.map((s) => patternProblem(s.operator, s.value)) : [] };
  if (!pair) return errors;
  if (draft.seconds.length === 0) errors.second = 'empty';
  else if (draft.seconds.length > MAX_RULE_VALUES) errors.second = 'tooManyValues';
  else if (!hasErrors(errors) && pairPatternText(draft).length > MAX_PAIR_PATTERN_LEN) errors.second = 'pairTooLong';
  return errors;
}

export const hasErrors = (e: DraftErrors): boolean => e.pattern !== null || e.second !== null || e.values.some((v) => v !== null);

/** Saved rule that cannot be applied (broken or unsafe regex in the title or in any value, each on its own method): skipped by scans. */
export function ruleProblem(rule: FilterRule): RegexProblem | null {
  const own = rule.operator === 'regex' ? regexProblem(rule.pattern) : null;
  if (own) return own;
  for (const s of secondValuesOf(rule)) {
    const problem = s.operator === 'regex' ? regexProblem(s.value) : null;
    if (problem) return problem;
  }
  return null;
}

/** Case-insensitive identity of a rule (field + operator + pattern + values in order): the server answers 409 for a second rule with the same stored JSON. */
const keyOf = (type: StoredRuleType, operator: RuleOperator, pattern: string, seconds: readonly RuleValue[]): string =>
  [type, operator, pattern.trim().toLowerCase(), ...(isPair(type) ? seconds.map((s) => `${s.operator}:${s.value.trim().toLowerCase()}`) : [])].join('\u0001');

export function findDuplicate(rules: readonly FilterRule[], draft: RuleDraft, ignoreId?: string): FilterRule | undefined {
  const k = keyOf(draft.type, draft.operator, draft.pattern, draft.seconds);
  return rules.find((r) => r.id !== ignoreId && keyOf(r.type, r.operator, r.pattern, secondValuesOf(r)) === k);
}

/* ------------------------------------------------------------------ matching (preview) */
function testPattern(operator: RuleOperator, pattern: string, value: string): boolean {
  const p = pattern.trim();
  if (!p) return false;
  const v = value.toLowerCase();
  if (operator === 'startsWith') return v.startsWith(p.toLowerCase());
  if (operator === 'contains') return v.includes(p.toLowerCase());
  if (regexProblem(p)) return false;
  return new RegExp(p, 'i').test(value.slice(0, 1024));
}

const SECOND_LABELS: Record<SecondKey, RegExp> = {
  path: /^(path|file|folder)$/i,
  resource: /^(hosts?|instance|resources?|buckets?|principal|image)$/i,
  namespace: /^namespace$/i,
};

function secondValues(f: Finding, key: SecondKey): string[] {
  return f.technical.filter((l) => SECOND_LABELS[key].test(l.label)).flatMap((l) => l.value.split(/[,\s]+/).filter(Boolean));
}

/** Does the draft rule match the finding? Mirrors the matcher semantics (case-insensitive; the title uses the rule's method, ANY second value matches on its own method). */
export function matchesFinding(draft: Pick<RuleDraft, 'type' | 'operator' | 'pattern' | 'seconds'>, f: Finding): boolean {
  const key = secondKeyOf(draft.type);
  if (draft.type === 'category') return testPattern(draft.operator, draft.pattern, f.category);
  // Legacy `path` rule: the pattern is matched against the item's paths alone, ANY path may match (no title condition).
  if (draft.type === 'path') return secondValues(f, 'path').some((v) => testPattern(draft.operator, draft.pattern, v));
  if (!testPattern(draft.operator, draft.pattern, f.title)) return false;
  if (!key) return true;
  const values = secondValues(f, key);
  return draft.seconds.some((s) => values.some((v) => testPattern(s.operator, s.value, v)));
}

export interface RulePreview {
  matched: Finding[];
  total: number;
}

export function previewRule(draft: RuleDraft, findings: readonly Finding[]): RulePreview {
  return { matched: findings.filter((f) => matchesFinding(draft, f)), total: findings.length };
}
