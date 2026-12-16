import { describe, expect, it } from 'vitest';
import { FILTER_RULES, FINDINGS } from '../../../mocks';
import { EMPTY_DRAFT, draftOf, findDuplicate, hasErrors, isLegacyPath, isPair, matchesFinding, pairPatternText, previewRule, ruleFromDraft, ruleProblem, secondOf, secondValuesOf, validateDraft, type RuleDraft } from './rules';

/** `second` is shorthand for ONE value on the draft's own method (the legacy single-value rule). */
const draft = ({ second, ...p }: Partial<RuleDraft> & { second?: string }): RuleDraft => {
  const d = { ...EMPTY_DRAFT, ...p };
  return second === undefined ? d : { ...d, seconds: [{ operator: d.operator, value: second }] };
};

describe('filter rule drafts', () => {
  it('knows the pair types and reads the second pattern of a saved rule', () => {
    expect(isPair('title')).toBe(false);
    expect(isPair('title+namespace')).toBe(true);
    const ns = FILTER_RULES.find((r) => r.id === 'rule-006');
    expect(ns && secondOf(ns)).toBe('^(kube-system|default)$');
    expect(ns && draftOf(ns).seconds).toEqual([{ operator: 'regex', value: '^(kube-system|default)$' }]);
  });

  it('requires a first pattern, and a second one for pair types', () => {
    expect(validateDraft(draft({}))).toEqual({ pattern: 'empty', second: null, values: [] });
    expect(validateDraft(draft({ type: 'title+path', pattern: 'x' }))).toEqual({ pattern: null, second: 'empty', values: [] }); // no value at all
    expect(validateDraft(draft({ type: 'title+path', pattern: 'x', second: ' ' }))).toEqual({ pattern: null, second: null, values: ['empty'] }); // a blank value
    expect(hasErrors(validateDraft(draft({ type: 'title+path', pattern: 'x', second: 'docs/' })))).toBe(false);
  });

  it('validates regex patterns on both fields', () => {
    expect(validateDraft(draft({ operator: 'regex', pattern: '(a+)+' })).pattern).toBe('nested');
    expect(validateDraft(draft({ type: 'title+namespace', operator: 'regex', pattern: '^ok$', second: '(' })).values).toEqual(['invalid']);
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

describe('legacy path rules and the stored-fields-only draft', () => {
  it('a draft holds only what the backend stores (no scope or note)', () => {
    expect(Object.keys(EMPTY_DRAFT).sort()).toEqual(['active', 'operator', 'pattern', 'seconds', 'type']);
    const legacy = FILTER_RULES.find((r) => r.type === 'path');
    expect(legacy?.id).toBe('rule-013');
    expect(legacy && draftOf(legacy)).toEqual({ type: 'path', operator: 'startsWith', pattern: 'vendor/', seconds: [], active: true });
    expect(legacy && ruleFromDraft(draftOf(legacy), { id: legacy.id, createdAt: legacy.createdAt })).toEqual(legacy);
  });

  it('a legacy path rule is a single-pattern rule matched against any path of the finding', () => {
    expect(isPair('path')).toBe(false);
    expect(isLegacyPath('path')).toBe(true);
    expect(validateDraft(draft({ type: 'path', pattern: 'vendor/' }))).toEqual({ pattern: null, second: null, values: [] });
    const finding = { ...FINDINGS[0], technical: [{ label: 'Path', value: 'src/a.js, vendor/lib/b.js' }] } as unknown as (typeof FINDINGS)[number];
    expect(matchesFinding(draft({ type: 'path', operator: 'startsWith', pattern: 'vendor/' }), finding)).toBe(true);
    expect(matchesFinding(draft({ type: 'path', operator: 'startsWith', pattern: 'docs/' }), finding)).toBe(false);
  });

  it('a pair rule is stored as ONE JSON text of at most 4000 characters (a single pattern stays at 500)', () => {
    const d = draft({ type: 'title+path', pattern: 'a'.repeat(300), second: 'b'.repeat(300) });
    expect(pairPatternText(d)).toBe(JSON.stringify({ title: 'a'.repeat(300), path: 'b'.repeat(300) }));
    expect(validateDraft(d)).toEqual({ pattern: null, second: null, values: [null] }); // 600 characters fit now
    const big = draft({ type: 'title+path', pattern: 'a'.repeat(400), seconds: Array.from({ length: 12 }, (_, i) => ({ operator: 'contains' as const, value: `${i}`.padEnd(400, 'b') })) });
    expect(validateDraft(big).second).toBe('pairTooLong');
    expect(validateDraft(draft({ pattern: 'x'.repeat(501) })).pattern).toBe('tooLong'); // the single-pattern cap
    expect(validateDraft(draft({ type: 'title+path', pattern: 'a', second: 'b'.repeat(501) })).values).toEqual(['tooLong']); // and each value
  });

  it('duplicates include the operator: same pattern with another operator is a different rule', () => {
    expect(findDuplicate(FILTER_RULES, draft({ type: 'title', operator: 'contains', pattern: 'billing export' }))?.id).toBe('rule-009');
    expect(findDuplicate(FILTER_RULES, draft({ type: 'title', operator: 'regex', pattern: 'billing export' }))).toBeUndefined();
  });
});

describe('multi-value pair rules (one rule, several values, each with its own method)', () => {
  const kubelet = '/var/lib/kubelet/pki/kubelet-server-';
  const efs = '/var/amazon/efs/privateKey.pem';
  const values = [
    { operator: 'contains' as const, value: kubelet },
    { operator: 'contains' as const, value: efs },
  ];
  const finding = (...paths: string[]) => ({ ...FINDINGS[0], title: 'Private Key in Certificates and Keys', technical: [{ label: 'Path', value: paths.join(', ') }] }) as unknown as (typeof FINDINGS)[number];
  const rule = draft({ type: 'title+path', operator: 'startsWith', pattern: 'Private Key in', seconds: values });

  it('matches when ANY value matches, and the title still has to match', () => {
    expect(matchesFinding(rule, finding(`${kubelet}2026.pem`))).toBe(true);
    expect(matchesFinding(rule, finding('/etc/x', efs))).toBe(true);
    expect(matchesFinding(rule, finding('/etc/x'))).toBe(false);
    expect(matchesFinding({ ...rule, pattern: 'Other title' }, finding(efs))).toBe(false);
  });

  it('each value uses its own method (the title keeps the rule method)', () => {
    const mixed = { ...rule, seconds: [{ operator: 'startsWith' as const, value: '/var/lib' }, { operator: 'regex' as const, value: '\\.pem$' }] };
    expect(matchesFinding(mixed, finding('/var/lib/x.txt'))).toBe(true);
    expect(matchesFinding(mixed, finding('/opt/KEY.PEM'))).toBe(true);
    expect(matchesFinding(mixed, finding('/x/var/lib/y'))).toBe(false); // startsWith is not contains
  });

  it('a rule round-trips through the draft: first value in `path`, the whole list in `seconds`', () => {
    const saved = ruleFromDraft(rule, { id: 'r1', createdAt: '2026-12-16' });
    expect(saved).toMatchObject({ type: 'title+path', operator: 'startsWith', path: kubelet, seconds: values });
    expect(draftOf(saved).seconds).toEqual(values);
    expect(secondValuesOf(saved)).toEqual(values);
    // one value on the rule's own method is the legacy shape: no `seconds`
    const single = ruleFromDraft(draft({ type: 'title+path', operator: 'contains', pattern: 't', second: 'p' }), { id: 'r2', createdAt: '2026-12-16' });
    expect(single).not.toHaveProperty('seconds');
    expect(secondValuesOf(single)).toEqual([{ operator: 'contains', value: 'p' }]);
  });

  it('validates every value on its own method and caps the list', () => {
    const bad = draft({ type: 'title+path', pattern: 'T', operator: 'contains', seconds: [{ operator: 'contains', value: '(' }, { operator: 'regex', value: '(a+)+' }, { operator: 'regex', value: 'ok$' }] });
    expect(validateDraft(bad).values).toEqual([null, 'nested', null]); // "(" is fine as a plain contains
    expect(validateDraft(draft({ type: 'title+path', pattern: 'T', seconds: Array.from({ length: 21 }, () => ({ operator: 'contains' as const, value: 'x' })) })).second).toBe('tooManyValues');
    expect(hasErrors(validateDraft(draft({ type: 'title+path', pattern: 'T', seconds: values })))).toBe(false);
  });

  it('a saved rule with an unsafe regex value is flagged (skipped by scans), whatever the rule method', () => {
    const r = ruleFromDraft(draft({ type: 'title+path', pattern: 'T', operator: 'contains', seconds: [{ operator: 'contains', value: 'a' }, { operator: 'regex', value: '(a+)+' }] }), { id: 'r3', createdAt: '2026-12-16' });
    expect(ruleProblem(r)).toBe('nested');
  });

  it('duplicates compare the whole ordered list with the methods', () => {
    const existing = ruleFromDraft(rule, { id: 'r9', createdAt: '2026-12-16' });
    expect(findDuplicate([existing], rule)?.id).toBe('r9');
    expect(findDuplicate([existing], { ...rule, seconds: [...values].reverse() })).toBeUndefined();
    expect(findDuplicate([existing], { ...rule, seconds: [values[0]!] })).toBeUndefined();
    expect(findDuplicate([existing], { ...rule, seconds: values.map((v) => ({ ...v, operator: 'regex' as const })) })).toBeUndefined();
  });
});
