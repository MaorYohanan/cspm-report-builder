import { describe, expect, it } from 'vitest';
import type { LegacyFinding } from '../report/legacy';
import { ensureSubscription, subscriptionLabel } from './pipeline';

const finding = (over: Partial<LegacyFinding>): LegacyFinding => ({ id: 'X-1', category: 'CSPM', title: 't', severity: 'high', description: '', impact: '', technical: [], policies: [], recs: [], priority: '', owner: '', ...over }) as LegacyFinding;

describe('ensureSubscription (user request 2026-12-07, item a)', () => {
  it('adds a Subscription line before the trailing Reference line and fills an EMPTY owner', () => {
    const f = finding({ category: 'VULN', technical: ['Resource: r1', 'Reference: https://example.test/x'], owner: '' });
    ensureSubscription([f], 'sub-acme');
    expect(f.technical).toEqual(['Resource: r1', 'Subscription: sub-acme', 'Reference: https://example.test/x']);
    expect(f.owner).toBe('sub-acme');
  });

  it('network exposure and secrets: the owner was only a resource name, it becomes the subscription', () => {
    const nexp = finding({ category: 'NEXP', technical: ['Entity: vm-1'], owner: 'vm-1' });
    const secr = finding({ category: 'SECR', technical: ['Resource: bucket-1'], owner: 'bucket-1' });
    ensureSubscription([nexp, secr], 'sub-acme');
    expect(nexp.owner).toBe('sub-acme');
    expect(secr.owner).toBe('sub-acme');
    expect(nexp.technical.at(-1)).toBe('Subscription: sub-acme');
    expect(secr.technical.at(-1)).toBe('Subscription: sub-acme');
  });

  it('never overrides a finding that already has a subscription / account line or a real owner', () => {
    const a = finding({ category: 'CSPM', technical: ['Subscription: other'], owner: 'other' });
    const b = finding({ category: 'EAPM', technical: ['Account: acct'], owner: 'acct' });
    const c = finding({ category: 'ISSUE', technical: ['Subscriptions: s1, s2'], owner: 'Project P' });
    ensureSubscription([a, b, c], 'sub-acme');
    expect(a.technical).toEqual(['Subscription: other']);
    expect(b.technical).toEqual(['Account: acct']);
    expect(c.technical).toEqual(['Subscriptions: s1, s2']);
    expect([a.owner, b.owner, c.owner]).toEqual(['other', 'acct', 'Project P']);
  });

  it('a real owner is kept even when only the subscription line is added', () => {
    const f = finding({ category: 'VULN', technical: ['Resource: r'], owner: 'Project P' });
    ensureSubscription([f], 'sub-acme');
    expect(f.owner).toBe('Project P');
    expect(f.technical).toEqual(['Resource: r', 'Subscription: sub-acme']);
  });

  it('without a name nothing is invented', () => {
    const f = finding({ category: 'NEXP', technical: ['Entity: vm-1'], owner: 'vm-1' });
    ensureSubscription([f], '');
    expect(f.technical).toEqual(['Entity: vm-1']);
    expect(f.owner).toBe('vm-1');
  });

  it('the label is the ONE account the server resolved, else the typed text', () => {
    expect(subscriptionLabel(' typed ', { ids: ['1'], externalIds: ['e'], names: ['Real Name'] })).toBe('Real Name');
    expect(subscriptionLabel(' typed ', { ids: ['1', '2'], externalIds: [], names: ['A', 'B'] })).toBe('typed');
    expect(subscriptionLabel('typed', null)).toBe('typed');
  });
});
