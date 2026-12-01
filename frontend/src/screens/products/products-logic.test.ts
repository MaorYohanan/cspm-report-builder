import { beforeEach, describe, expect, it } from 'vitest';
import { PRODUCT_LIMITS } from '../../lib/productRules';
import { ALL_PIPELINE_TYPES, scanPlan } from '../../mocks/ext-products';
import { capLevel, removalReach, sweepIds } from './_parts/memoryModel';
import { forcedScanError, planDuration } from './_parts/scanModel';
import { useProductsStore, versionsFor, type ProductInput } from './_parts/store';
import { validateProduct, validateSubscriptionId } from './_parts/validate';

const store = () => useProductsStore.getState();
const product = (id: string) => store().products.find((p) => p.id === id)!;
beforeEach(() => store().reset());

const OK: ProductInput = { name: 'new-product', owner: '', ownerEmail: 'a@b.c', env: '', scanFrequency: 'quarterly', subscriptionIds: ['s1'] };

describe('product form validation = the backend `_validate_product_fields`', () => {
  it('accepts an empty owner and an empty environment (the backend does)', () => {
    expect(validateProduct(OK, [])).toEqual({});
  });

  it('requires the e-mail, with an "@", at most 254 characters', () => {
    expect(validateProduct({ ...OK, ownerEmail: '' }, []).ownerEmail).toBe('scr.products-registry.form.err.emailRequired');
    expect(validateProduct({ ...OK, ownerEmail: 'nope' }, []).ownerEmail).toBe('scr.products-registry.form.err.emailInvalid');
    expect(validateProduct({ ...OK, ownerEmail: `a@${'x'.repeat(PRODUCT_LIMITS.ownerEmailMax)}` }, []).ownerEmail).toBe('scr.products-registry.form.err.emailLong');
  });

  it('caps the name and the owner at 100 and the environment at 100 (free text)', () => {
    expect(validateProduct({ ...OK, name: 'n'.repeat(100) }, []).name).toBeUndefined();
    expect(validateProduct({ ...OK, name: 'n'.repeat(101) }, []).name).toBe('scr.products-registry.form.err.nameLong');
    expect(validateProduct({ ...OK, name: '   ' }, []).name).toBe('scr.products-registry.form.err.nameRequired');
    expect(validateProduct({ ...OK, owner: 'o'.repeat(101) }, []).owner).toBe('scr.products-registry.form.err.ownerLong');
    expect(validateProduct({ ...OK, env: 'AWS Production' }, []).env).toBeUndefined();
    expect(validateProduct({ ...OK, env: 'e'.repeat(101) }, []).env).toBe('scr.products-registry.form.err.envLong');
  });

  it('needs 1 to 50 subscription ids of at most 100 characters', () => {
    expect(validateProduct({ ...OK, subscriptionIds: [] }, []).subscriptionIds).toBe('scr.products-registry.form.err.subsRequired');
    expect(validateProduct({ ...OK, subscriptionIds: Array.from({ length: 50 }, (_, i) => `s${i}`) }, []).subscriptionIds).toBeUndefined();
    expect(validateProduct({ ...OK, subscriptionIds: Array.from({ length: 51 }, (_, i) => `s${i}`) }, []).subscriptionIds).toBe('scr.products-registry.form.err.subsTooMany');
    expect(validateProduct({ ...OK, subscriptionIds: ['x'.repeat(101)] }, []).subscriptionIds).toBe('scr.products-registry.form.err.subLong');
  });

  it('keeps the unique-name check (case-insensitive)', () => {
    expect(validateProduct({ ...OK, name: 'Payments-Platform' }, ['payments-platform']).name).toBe('scr.products-registry.form.err.nameTaken');
  });

  it('a subscription id typed into the input follows the server rules: length, no path traversal, no duplicates, at most 50', () => {
    expect(validateSubscriptionId('', [])).toBe('scr.products-registry.form.err.subEmpty');
    expect(validateSubscriptionId('x'.repeat(101), [])).toBe('scr.products-registry.form.err.subLong');
    expect(validateSubscriptionId('../etc', [])).toBe('scr.products-registry.form.err.subTraversal');
    expect(validateSubscriptionId('s1', ['s1'])).toBe('scr.products-registry.form.err.subDuplicate');
    expect(validateSubscriptionId('s51', Array.from({ length: 50 }, (_, i) => `s${i}`))).toBe('scr.products-registry.form.err.subsTooMany');
    // anything else the server accepts, e.g. GCP "projects/x" or a UUID, is fine
    expect(validateSubscriptionId('projects/acme-prod', [])).toBeNull();
  });
});

describe('scan semantics (store)', () => {
  it('a scan creates a Major draft at once and does not touch the pipeline status or the last published date', () => {
    const before = product('customer-portal');
    const res = store().startScan('customer-portal', before.subscriptionIds);
    expect(res).toMatchObject({ ok: true, version: '2.0' });
    const after = product('customer-portal');
    expect(after).toMatchObject({ lastPublishedAt: before.lastPublishedAt, lastPublishedVersion: '1.4', scanStatus: before.scanStatus, draftExists: true, version: '2.0' });
    expect(versionsFor(store().versions, 'customer-portal').at(-1)).toMatchObject({ version: '2.0', status: 'draft' });
    expect(store().scans[0]).toMatchObject({ status: 'running', draftVersion: '2.0', finishedAt: null });
  });

  it('finishing the scan fills the draft and records the result, still without moving the pipeline', () => {
    const res = store().startScan('customer-portal', product('customer-portal').subscriptionIds);
    if (!res.ok) throw new Error('start failed');
    const plan = scanPlan('customer-portal', ALL_PIPELINE_TYPES);
    const done = store().finishScan(res.scanId, plan, planDuration(plan));
    expect(done?.status).toBe('done');
    expect(versionsFor(store().versions, 'customer-portal').at(-1)?.findingsCount).toBe(done?.imported);
    expect(product('customer-portal').lastPublishedVersion).toBe('1.4');
    expect(store().finishScan(res.scanId, plan, 1)?.id).toBe(res.scanId); // idempotent
  });

  it('refuses a second scan while the draft is open (draft_exists), foreign subscriptions and an empty selection', () => {
    const subs = product('customer-portal').subscriptionIds;
    expect(store().startScan('customer-portal', subs).ok).toBe(true);
    expect(store().startScan('customer-portal', subs)).toEqual({ ok: false, reason: 'draft_exists' });
    expect(store().startScan('data-lake', [])).toEqual({ ok: false, reason: 'noSubscriptions' });
    expect(store().startScan('data-lake', ['sub-acme-sandbox'])).toEqual({ ok: false, reason: 'invalidSubscriptions' });
    expect(store().startScan('nope', ['x'])).toEqual({ ok: false, reason: 'notFound' });
  });

  it('payments-platform has an open draft (2.1): a scan is refused', () => {
    expect(store().startScan('payments-platform', product('payments-platform').subscriptionIds)).toEqual({ ok: false, reason: 'draft_exists' });
  });

  it('publishing the draft is what moves the pipeline; the next scan is Major again (5.0)', () => {
    const subs = product('data-lake').subscriptionIds; // quarterly: publishing today puts the next due date 3 months out
    expect(store().startScan('data-lake', subs)).toMatchObject({ ok: true, version: '4.0' });
    store().publishVersion('data-lake@4.0');
    expect(product('data-lake')).toMatchObject({ lastPublishedVersion: '4.0', draftExists: false, scanStatus: 'ok' });
    expect(store().startScan('data-lake', subs)).toMatchObject({ ok: true, version: '5.0' });
  });

  it('a failed scan leaves its empty draft on the timeline (the user deletes it)', () => {
    const res = store().startScan('legacy-billing', product('legacy-billing').subscriptionIds);
    if (!res.ok) throw new Error('start failed');
    const plan = scanPlan('legacy-billing', ALL_PIPELINE_TYPES);
    expect(store().finishScan(res.scanId, plan, planDuration(plan))?.status).toBe('failed');
    expect(versionsFor(store().versions, 'legacy-billing').at(-1)).toMatchObject({ version: '6.0', status: 'draft', findingsCount: 0 });
    expect(product('legacy-billing').lastPublishedVersion).toBe('5.7');
  });

  it('closing in the background lets the job finish by itself later (the timer is cleared by reset)', () => {
    const res = store().startScan('customer-portal', product('customer-portal').subscriptionIds);
    if (!res.ok) throw new Error('start failed');
    const plan = scanPlan('customer-portal', ALL_PIPELINE_TYPES);
    store().finishScanInBackground(res.scanId, plan, planDuration(plan), 60_000);
    expect(store().scans[0]?.status).toBe('running');
    store().reset(); // clears the pending job: nothing leaks into other tests
    expect(store().scans.some((s) => s.status === 'running' && s.productId === 'customer-portal')).toBe(false);
  });

  it('the simulated scan uses no query type picker: every pipeline type runs', () => {
    expect(scanPlan('customer-portal', ALL_PIPELINE_TYPES).steps.map((s) => s.type)).toEqual([...ALL_PIPELINE_TYPES]);
  });

  it('maps the mock switch ?scanError= to the server answers', () => {
    expect(forcedScanError('501')).toBe('notConfigured');
    expect(forcedScanError('network')).toBe('network');
    expect(forcedScanError('generic')).toBe('generic');
    expect(forcedScanError(null)).toBeNull();
    expect(forcedScanError('x')).toBeNull();
  });
});

describe('saving a version (store)', () => {
  it('with no draft: Minor 1.4 -> 1.5, Major 1.4 -> 2.0, always saved as a draft', () => {
    expect(store().saveVersion('customer-portal', 'minor', 'n')).toMatchObject({ ok: true, version: '1.5' });
    const v = versionsFor(store().versions, 'customer-portal').at(-1);
    expect(v).toMatchObject({ version: '1.5', status: 'draft', note: 'n' });
  });

  it('a draft blocks Major / Minor (409) and only "draft" updates it in place', () => {
    expect(store().saveVersion('payments-platform', 'major', '')).toEqual({ ok: false, reason: 'draft_exists' });
    expect(store().saveVersion('payments-platform', 'minor', '')).toEqual({ ok: false, reason: 'draft_exists' });
    const count = versionsFor(store().versions, 'payments-platform').length;
    expect(store().saveVersion('payments-platform', 'draft', 'changed')).toMatchObject({ ok: true, version: '2.1', kind: 'draft' });
    expect(versionsFor(store().versions, 'payments-platform')).toHaveLength(count);
    expect(versionsFor(store().versions, 'payments-platform').at(-1)?.note).toBe('changed');
  });

  it('updating a draft that does not exist is refused (400)', () => {
    expect(store().saveVersion('customer-portal', 'draft', '')).toEqual({ ok: false, reason: 'no_draft' });
  });

  it('the minor number rolls over: 1.9 -> 2.0', () => {
    const s = store();
    useProductsStore.setState({ versions: [...s.versions, { id: 'customer-portal@1.9', productId: 'customer-portal', version: '1.9', status: 'published', risk: 1, tier: 1, findingsCount: 1, date: '2026-11-15', author: 'x', note: '' }] });
    expect(store().saveVersion('customer-portal', 'minor', '')).toMatchObject({ ok: true, version: '2.0' });
  });

  it('deleting: a published version is refused, a draft is deleted unless a scan of the product runs', () => {
    expect(store().deleteVersion('payments-platform@2.0')).toEqual({ ok: false, reason: 'published' });
    const s = store();
    useProductsStore.setState({ scans: [{ ...s.scans[0]!, id: 'r', productId: 'payments-platform', status: 'running', finishedAt: null }, ...s.scans] });
    expect(store().deleteVersion('payments-platform@2.1')).toEqual({ ok: false, reason: 'scanRunning' });
    useProductsStore.setState({ scans: store().scans.filter((x) => x.id !== 'r') });
    expect(store().deleteVersion('payments-platform@2.1')).toEqual({ ok: true });
    expect(product('payments-platform')).toMatchObject({ draftExists: false, version: '2.0' });
  });
});

describe('memory removal side effects', () => {
  it('removes the entry and the same-rule / same-source / same-subscription entries, never other sources', () => {
    const s = store();
    const base = s.memory.find((m) => m.id === 'mem-001')!;
    useProductsStore.setState({
      memory: [
        ...s.memory,
        { ...base, id: 'sib', title: 'older title of the same rule' },
        { ...base, id: 'other-source', title: 'same rule, another decision', source: 'acknowledged' },
        { ...base, id: 'other-sub', subscription: 'acme-preprod' },
      ],
    });
    expect(sweepIds(store().memory, ['mem-001']).sort()).toEqual(['mem-001', 'sib']);
    expect(removalReach(store().memory, ['mem-001'])).toBe(2);
    expect(store().removeMemory(['mem-001'])).toBe(2);
    const left = store().memory.map((m) => m.id);
    expect(left).toContain('other-source');
    expect(left).toContain('other-sub');
  });

  it('entries without a rule key only match themselves', () => {
    expect(sweepIds(store().memory, ['mem-002'])).toEqual(['mem-002']);
  });

  it('the cap is 2000 entries per product', () => {
    expect([capLevel(0), capLevel(1799), capLevel(1800), capLevel(1999), capLevel(2000)]).toEqual(['ok', 'ok', 'near', 'near', 'full']);
  });
});
