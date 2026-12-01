import type { Finding, FilterRule, RuleOperator, RuleType, StoredRuleType } from '../../../mocks';
import { MAX_PATTERN_LEN, regexProblem, type RegexProblem } from './regexSafety';

export const PAIR_TYPES: readonly RuleType[] = ['title+path', 'title+resource', 'title+namespace'];
export type SecondKey = 'path' | 'resource' | 'namespace';

export const isPair = (type: StoredRuleType): boolean => (PAIR_TYPES as readonly StoredRuleType[]).includes(type);
export const isLegacyPath = (type: StoredRuleType): boolean => type === 'path';
export const secondKeyOf = (type: StoredRuleType): SecondKey | null => (type === 'title+path' ? 'path' : type === 'title+resource' ? 'resource' : type === 'title+namespace' ? 'namespace' : null);

/** Second pattern of a pair rule (path / resource / namespace). */
export function secondOf(rule: Pick<FilterRule, 'type' | 'path' | 'resource' | 'namespace'>): string {
  const key = secondKeyOf(rule.type);
  return key ? (rule[key] ?? '') : '';
}

/** The editable shape of a rule (what the drawer form holds): only what the backend stores. */
export interface RuleDraft {
  type: StoredRuleType;
  operator: RuleOperator;
  pattern: string;
  second: string;
  active: boolean;
}

export const EMPTY_DRAFT: RuleDraft = { type: 'title', operator: 'contains', pattern: '', second: '', active: true };

export function draftOf(rule: FilterRule): RuleDraft {
  return { type: rule.type, operator: rule.operator, pattern: rule.pattern, second: secondOf(rule), active: rule.active };
}

export function ruleFromDraft(draft: RuleDraft, base: Pick<FilterRule, 'id' | 'createdAt'>): FilterRule {
  const key = secondKeyOf(draft.type);
  return {
    ...base,
    type: draft.type,
    operator: draft.operator,
    pattern: draft.pattern.trim(),
    ...(key ? { [key]: draft.second.trim() } : {}),
    active: draft.active,
  };
}

/** `pairTooLong`: a pair rule is stored as ONE JSON text `{"title": ..., "<second>": ...}` in the 500-character pattern column. */
export type FieldProblem = RegexProblem | 'pairTooLong' | null;
export interface DraftErrors {
  pattern: FieldProblem;
  second: FieldProblem;
}

function patternProblem(operator: RuleOperator, value: string): FieldProblem {
  const v = value.trim();
  if (!v) return 'empty';
  if (v.length > MAX_PATTERN_LEN) return 'tooLong';
  return operator === 'regex' ? regexProblem(v) : null;
}

/** The text the server stores and length-checks (500) for a pair rule (legacy `rule-dialog.js` builds the same JSON). */
export const pairPatternText = (draft: Pick<RuleDraft, 'type' | 'pattern' | 'second'>): string => {
  const key = secondKeyOf(draft.type);
  return key ? JSON.stringify({ title: draft.pattern.trim(), [key]: draft.second.trim() }) : draft.pattern.trim();
};

export function validateDraft(draft: RuleDraft): DraftErrors {
  const pair = isPair(draft.type);
  const errors: DraftErrors = { pattern: patternProblem(draft.operator, draft.pattern), second: pair ? patternProblem(draft.operator, draft.second) : null };
  if (pair && errors.pattern === null && errors.second === null && pairPatternText(draft).length > MAX_PATTERN_LEN) errors.second = 'pairTooLong';
  return errors;
}

export const hasErrors = (e: DraftErrors): boolean => e.pattern !== null || e.second !== null;

/** Saved rule that cannot be applied (broken or unsafe regex): skipped by scans. */
export function ruleProblem(rule: FilterRule): RegexProblem | null {
  if (rule.operator !== 'regex') return null;
  return regexProblem(rule.pattern) ?? (isPair(rule.type) ? regexProblem(secondOf(rule)) : null);
}

/** Case-insensitive identity of a rule (field + operator + pattern): the server answers 409 for a second rule with the same key. */
const keyOf = (type: StoredRuleType, operator: RuleOperator, pattern: string, second: string): string => [type, operator, pattern.trim().toLowerCase(), isPair(type) ? second.trim().toLowerCase() : ''].join('\u0001');

export function findDuplicate(rules: readonly FilterRule[], draft: RuleDraft, ignoreId?: string): FilterRule | undefined {
  const k = keyOf(draft.type, draft.operator, draft.pattern, draft.second);
  return rules.find((r) => r.id !== ignoreId && keyOf(r.type, r.operator, r.pattern, secondOf(r)) === k);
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

/** Does the draft rule match the finding? Mirrors the matcher semantics (case-insensitive, operator on both patterns). */
export function matchesFinding(draft: Pick<RuleDraft, 'type' | 'operator' | 'pattern' | 'second'>, f: Finding): boolean {
  const key = secondKeyOf(draft.type);
  if (draft.type === 'category') return testPattern(draft.operator, draft.pattern, f.category);
  // Legacy `path` rule: the pattern is matched against the item's paths alone, ANY path may match (no title condition).
  if (draft.type === 'path') return secondValues(f, 'path').some((v) => testPattern(draft.operator, draft.pattern, v));
  if (!testPattern(draft.operator, draft.pattern, f.title)) return false;
  if (!key) return true;
  return secondValues(f, key).some((v) => testPattern(draft.operator, draft.second, v));
}

export interface RulePreview {
  matched: Finding[];
  total: number;
}

export function previewRule(draft: RuleDraft, findings: readonly Finding[]): RulePreview {
  return { matched: findings.filter((f) => matchesFinding(draft, f)), total: findings.length };
}
