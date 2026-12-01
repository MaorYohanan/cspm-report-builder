import type { Finding, FilterRule, RuleOperator, RuleType } from '../../../mocks';
import { MAX_PATTERN_LEN, regexProblem, type RegexProblem } from './regexSafety';

export const PAIR_TYPES: readonly RuleType[] = ['title+path', 'title+resource', 'title+namespace'];
export type SecondKey = 'path' | 'resource' | 'namespace';

export const isPair = (type: RuleType): boolean => PAIR_TYPES.includes(type);
export const secondKeyOf = (type: RuleType): SecondKey | null => (type === 'title+path' ? 'path' : type === 'title+resource' ? 'resource' : type === 'title+namespace' ? 'namespace' : null);

/** Second pattern of a pair rule (path / resource / namespace). */
export function secondOf(rule: Pick<FilterRule, 'type' | 'path' | 'resource' | 'namespace'>): string {
  const key = secondKeyOf(rule.type);
  return key ? (rule[key] ?? '') : '';
}

/** The editable shape of a rule (what the drawer form holds). */
export interface RuleDraft {
  type: RuleType;
  operator: RuleOperator;
  pattern: string;
  second: string;
  scope: string | null;
  note: string;
  active: boolean;
}

export const EMPTY_DRAFT: RuleDraft = { type: 'title', operator: 'contains', pattern: '', second: '', scope: null, note: '', active: true };

export function draftOf(rule: FilterRule): RuleDraft {
  return { type: rule.type, operator: rule.operator, pattern: rule.pattern, second: secondOf(rule), scope: rule.scope, note: rule.note, active: rule.active };
}

export function ruleFromDraft(draft: RuleDraft, base: Pick<FilterRule, 'id' | 'hits' | 'createdBy' | 'createdAt'>): FilterRule {
  const key = secondKeyOf(draft.type);
  return {
    ...base,
    type: draft.type,
    operator: draft.operator,
    pattern: draft.pattern.trim(),
    ...(key ? { [key]: draft.second.trim() } : {}),
    active: draft.active,
    scope: draft.scope,
    note: draft.note.trim(),
  };
}

export type FieldProblem = RegexProblem | null;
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

export function validateDraft(draft: RuleDraft): DraftErrors {
  return {
    pattern: patternProblem(draft.operator, draft.pattern),
    second: isPair(draft.type) ? patternProblem(draft.operator, draft.second) : null,
  };
}

export const hasErrors = (e: DraftErrors): boolean => e.pattern !== null || e.second !== null;

/** Saved rule that cannot be applied (broken or unsafe regex): skipped by scans. */
export function ruleProblem(rule: FilterRule): RegexProblem | null {
  if (rule.operator !== 'regex') return null;
  return regexProblem(rule.pattern) ?? (isPair(rule.type) ? regexProblem(secondOf(rule)) : null);
}

/** Case-insensitive identity of a rule: the server answers 409 for a second rule with the same key. */
const keyOf = (type: RuleType, operator: RuleOperator, pattern: string, second: string): string => [type, operator, pattern.trim().toLowerCase(), isPair(type) ? second.trim().toLowerCase() : ''].join('\u0001');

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
