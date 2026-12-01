import { describe, expect, it } from 'vitest';
import { FILTER_RULES, FINDINGS } from '../../../mocks';
import { EMPTY_DRAFT, draftOf, findDuplicate, hasErrors, isPair, previewRule, ruleProblem, secondOf, validateDraft, type RuleDraft } from './rules';

const draft = (p: Partial<RuleDraft>): RuleDraft => ({ ...EMPTY_DRAFT, ...p });

describe('filter rule drafts', () => {
  it('knows the pair types and reads the second pattern of a saved rule', () => {
    expect(isPair('title')).toBe(false);
    expect(isPair('title+namespace')).toBe(true);
    const ns = FILTER_RULES.find((r) => r.id === 'rule-006');
    expect(ns && secondOf(ns)).toBe('^(kube-system|default)$');
    expect(ns && draftOf(ns).second).toBe('^(kube-system|default)$');
  });

  it('requires a first pattern, and a second one for pair types', () => {
    expect(validateDraft(draft({}))).toEqual({ pattern: 'empty', second: null });
    expect(validateDraft(draft({ type: 'title+path', pattern: 'x' }))).toEqual({ pattern: null, second: 'empty' });
    expect(hasErrors(validateDraft(draft({ type: 'title+path', pattern: 'x', second: 'docs/' })))).toBe(false);
  });

  it('validates regex patterns on both fields', () => {
    expect(validateDraft(draft({ operator: 'regex', pattern: '(a+)+' })).pattern).toBe('nested');
    expect(validateDraft(draft({ type: 'title+namespace', operator: 'regex', pattern: '^ok$', second: '(' })).second).toBe('invalid');
    expect(validateDraft(draft({ operator: 'contains', pattern: '(' })).pattern).toBeNull(); // only regex is parsed
  });

  it('flags saved rules the scans would skip (the broken fixture rule)', () => {
    const broken = FILTER_RULES.filter((r) => ruleProblem(r) !== null).map((r) => r.id);
    expect(broken).toEqual(['rule-007']);
  });

  it('detects duplicates case-insensitively, ignoring the rule being edited', () => {
    const existing = FILTER_RULES.find((r) => r.id === 'rule-009');
    expect(existing?.active).toBe(true);
    const dup = findDuplicate(FILTER_RULES, draft({ type: 'title', operator: 'contains', pattern: '  BILLING Export ' }));
    expect(dup?.id).toBe('rule-009');
    expect(findDuplicate(FILTER_RULES, draft({ type: 'title', operator: 'contains', pattern: 'billing export' }), 'rule-009')).toBeUndefined();
    // another operator or field is a different rule
    expect(findDuplicate(FILTER_RULES, draft({ type: 'title', operator: 'startsWith', pattern: 'billing export' }))).toBeUndefined();
    // a disabled duplicate is found too (the UI then offers to enable it)
    expect(findDuplicate(FILTER_RULES, draft({ type: 'category', operator: 'contains', pattern: 'eolm' }))?.active).toBe(false);
  });

  it('pair rules are identical only when both patterns match', () => {
    expect(findDuplicate(FILTER_RULES, draft({ type: 'title+path', operator: 'startsWith', pattern: 'example credentials found', second: 'DOCS/' }))?.id).toBe('rule-004');
    expect(findDuplicate(FILTER_RULES, draft({ type: 'title+path', operator: 'startsWith', pattern: 'Example credentials found', second: 'other/' }))).toBeUndefined();
  });

  it('previews how many findings of the current report a rule would exclude', () => {
    const none = previewRule(draft({ pattern: 'zzz-no-such-title' }), FINDINGS);
    expect(none.total).toBe(FINDINGS.length);
    expect(none.matched).toHaveLength(0);
    const secrets = previewRule(draft({ type: 'category', operator: 'contains', pattern: 'secr' }), FINDINGS);
    expect(secrets.matched.length).toBe(FINDINGS.filter((f) => f.category === 'SECR').length);
    expect(secrets.matched.length).toBeGreaterThan(0);
    const some = FINDINGS[0];
    const escaped = (some?.title ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const exact = previewRule(draft({ operator: 'regex', pattern: `^${escaped}$` }), FINDINGS);
    expect(exact.matched.map((f) => f.id)).toContain(some?.id);
    // an unsafe regex matches nothing instead of running
    expect(previewRule(draft({ operator: 'regex', pattern: '(a+)+' }), FINDINGS).matched).toHaveLength(0);
  });
});
