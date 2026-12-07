import { describe, expect, it } from 'vitest';
import { blankMeta } from './defaults';
import { productPrefillPatch } from './productPrefill';

const product = { name: 'Payments', env: 'prod, dev', subscriptionIds: ['s1', ' s2 ', ''] };

describe('productPrefillPatch (user request 2026-12-07, item g)', () => {
  it('fills the empty fields: client = product name, ids one per line, the known stages, today', () => {
    expect(productPrefillPatch(blankMeta(), product, null, '07/12/2026')).toEqual({ client: 'Payments', subscriptionIds: 's1\ns2', env: 'prod,dev', reportDate: '07/12/2026' });
  });

  it('a free-text environment is not a stage: env stays as it is', () => {
    expect(productPrefillPatch(blankMeta(), { ...product, env: 'AWS' }, null, '07/12/2026')).not.toHaveProperty('env');
  });

  it('takes consultant / team / organisation / cloud / footer / cover note from the saved profile, never the summary texts or the language', () => {
    const patch = productPrefillPatch(blankMeta(), product, { consultant: 'C', teamName: 'T', orgName: 'O', cloud: 'AWS', footerText: 'F', coverNote: 'N', execSummary: 'S', keyTopics: 'K', reportLang: 'en' }, 'd');
    expect(patch).toMatchObject({ consultant: 'C', teamName: 'T', orgName: 'O', cloud: 'AWS', footerText: 'F', coverNote: 'N' });
    expect(patch).not.toHaveProperty('execSummary');
    expect(patch).not.toHaveProperty('keyTopics');
    expect(patch).not.toHaveProperty('reportLang');
  });

  it('the answer of the new-check dialog wins over the product data and over what the report holds', () => {
    const typed = { ...blankMeta('01/01/2026'), subscriptionIds: 'old', env: 'prod' };
    expect(productPrefillPatch(typed, product, null, 'd', false, { subscriptionIds: ['s2', ' s3 '], env: 'dev' })).toMatchObject({ subscriptionIds: 's2\ns3', env: 'dev' });
    expect(productPrefillPatch(typed, product, null, 'd', false, { env: '' })).toMatchObject({ env: '' });
    expect(productPrefillPatch(typed, product, null, 'd', false, { env: 'staging' })).toMatchObject({ env: '' }); // not a stage
  });

  it('what the user typed is kept; a value that is exactly the saved profile (applied to a blank report) is replaced by the product data', () => {
    const typed = { ...blankMeta('01/01/2026'), client: 'Typed', consultant: 'Mine', subscriptionIds: 'x' };
    expect(productPrefillPatch(typed, product, { consultant: 'C', client: 'Saved' }, 'd')).toEqual({ env: 'prod,dev' });
    const fromProfile = { ...blankMeta(), client: 'Saved', subscriptionIds: 'sx', env: 'test' };
    expect(productPrefillPatch(fromProfile, product, { client: 'Saved', subscriptionIds: 'sx', env: 'test' }, 'd')).toMatchObject({ client: 'Payments', subscriptionIds: 's1\ns2', env: 'prod,dev' });
  });

  it('switching products replaces the three product fields even when filled, and clears an environment the new product has no stage for', () => {
    const old = { ...blankMeta('01/01/2026'), client: 'Old', subscriptionIds: 'old', env: 'test' };
    expect(productPrefillPatch(old, { name: 'New', env: 'AWS', subscriptionIds: [] }, null, 'd', true)).toEqual({ client: 'New', env: '' });
  });
});
