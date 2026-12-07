import { describe, expect, it } from 'vitest';
import { fixtureBody } from '../../../test/fixtures';
import { itemsOf } from '../../../lib/wiz/rowView';
import type { WizQueryTypeId } from '../../../lib/wiz/types';
import { autoFillPatch, buildAutoFill, extractAutoFill, shouldOfferAutoFill } from './autofill';
import { narrowToSubscription } from './scope';

const nodesOf = (type: WizQueryTypeId) => (fixtureBody(`wiz.issues.${type}`) as Record<string, { nodes: Array<Record<string, unknown>> }>)[type]?.nodes ?? [];

describe('auto-fill facts (legacy extractWiziAutoFillData)', () => {
  it('reads the subscription ids (names when a node has no id), the clouds and the topic of the type', () => {
    const facts = extractAutoFill(itemsOf('configurationFindings', nodesOf('configurationFindings')));
    expect(facts.subscriptions).toEqual(['ext-001', 'ext-002', 'ext-003']);
    expect(facts.clouds).toEqual(['Azure', 'AWS', 'GCP']);
    expect(facts.topics).toEqual(['תצורת ענן (CSPM)']);
  });

  it('an issues query offers no topic; vulnerabilities add one per asset type', () => {
    expect(extractAutoFill(itemsOf('issues', nodesOf('issues'))).topics).toEqual([]);
    const topics = extractAutoFill(itemsOf('vulnerabilityFindings', nodesOf('vulnerabilityFindings'))).topics;
    expect(topics).toContain('פגיעויות ב-VIRTUAL MACHINE');
    expect(topics).toContain('פגיעויות (Vulnerabilities)');
  });

  it('query: the typed subscription is the client; bulk: the external ids the server resolved, else their names; nothing found = no offer', () => {
    const items = itemsOf('configurationFindings', nodesOf('configurationFindings'));
    expect(buildAutoFill({ path: 'query', items, subscriptionText: ' my-sub ', resolved: null })?.client).toBe('my-sub');
    expect(buildAutoFill({ path: 'query', items, subscriptionText: '', resolved: null })?.client).toBe('ext-001, ext-002, ext-003');
    expect(buildAutoFill({ path: 'bulk', items, subscriptionText: 'typed', resolved: { ids: ['i'], externalIds: ['e1', 'e2'], names: ['n'] } })?.client).toBe('e1, e2');
    expect(buildAutoFill({ path: 'bulk', items, subscriptionText: 'typed', resolved: { ids: ['i'], externalIds: [], names: ['n'] } })?.client).toBe('n');
    expect(buildAutoFill({ path: 'bulk', items: [], subscriptionText: '', resolved: null })).toBeNull();
  });
});

describe('auto-fill patch: never overwrites', () => {
  const data = { client: 'Acme', cloud: 'Azure', keyTopics: 'topic' };
  it('fills the empty fields (and today\'s date when it is empty too)', () => {
    expect(autoFillPatch({ client: '', cloud: '', keyTopics: '', reportDate: '' }, data, '03/12/2026')).toEqual({ client: 'Acme', cloud: 'Azure', keyTopics: 'topic', reportDate: '03/12/2026' });
  });
  it('leaves every field that already has text alone', () => {
    expect(autoFillPatch({ client: '', cloud: 'Mine', keyTopics: ' x ', reportDate: '01/01/2026' }, data, '03/12/2026')).toEqual({ client: 'Acme' });
    expect(autoFillPatch({ client: 'Kept', cloud: 'Mine', keyTopics: 'x', reportDate: '01/01/2026' }, data, '03/12/2026')).toEqual({});
  });
  it('is only offered while the client is empty', () => {
    expect(shouldOfferAutoFill({ client: '  ' })).toBe(true);
    expect(shouldOfferAutoFill({ client: 'Acme' })).toBe(false);
  });
});

describe('decision D3: software supply chain is narrowed in the browser', () => {
  const items = itemsOf('softwareSupplyChainFindings', nodesOf('softwareSupplyChainFindings'));
  it('keeps the nodes of the resolved subscription names only', () => {
    expect(narrowToSubscription('softwareSupplyChainFindings', items, { ids: [], externalIds: [], names: ['sub-001'] })).toHaveLength(1);
    expect(narrowToSubscription('softwareSupplyChainFindings', items, { ids: [], externalIds: [], names: ['sub-001', 'sub-003'] })).toHaveLength(2);
  });
  it('narrows nothing when the server resolved no name, and never another type', () => {
    expect(narrowToSubscription('softwareSupplyChainFindings', items, null)).toHaveLength(3);
    expect(narrowToSubscription('softwareSupplyChainFindings', items, { ids: [], externalIds: [], names: [] })).toHaveLength(3);
    expect(narrowToSubscription('issues', items, { ids: [], externalIds: [], names: ['sub-001'] })).toHaveLength(3);
  });
  it('also keeps a node by its external id (on SSC Wiz returns only the external id; the name may be missing)', () => {
    const bare = itemsOf('softwareSupplyChainFindings', [
      { id: 'a', resource: { subscription: { externalId: '111122223333' } } },
      { id: 'b', resource: { subscription: { externalId: '999988887777' } } },
      { id: 'c', resource: { subscription: null } },
    ]);
    const kept = narrowToSubscription('softwareSupplyChainFindings', bare, { ids: [], externalIds: ['111122223333'], names: ['Named but not stamped'] });
    expect(kept.map((i) => (i.node as { id: string }).id)).toEqual(['a']);
  });
});
