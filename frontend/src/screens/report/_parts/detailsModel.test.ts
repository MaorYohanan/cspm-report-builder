import { describe, expect, it } from 'vitest';
import { blankMeta } from '../../../lib/report/defaults';
import type { DocMeta } from '../../../lib/report/doc';
import { RISK_LABELS } from '../../../lib/report/risk';
import { cloudChoice, cloudIsFreeText, detailsPatch, metaToDetails, subscriptionList, unknownEnvs } from './detailsModel';

const meta = (over: Partial<DocMeta> = {}): DocMeta => ({ ...blankMeta('02/12/2026'), ...over });
const label = RISK_LABELS[2];

describe('metaToDetails: the form is a view of the saved texts', () => {
  it('reads every field of a filled report', () => {
    const { values, rawRange, customRisk } = metaToDetails(
      meta({ client: 'Example Client Ltd', subscriptionIds: 'sub-a\nsub-b', cloud: 'GCP', env: 'prod,dev', range: '01/11/2026 - 30/11/2026', reportRisk: RISK_LABELS[3], reportVersion: '2.1-draft', teamName: 'Team A', orgName: 'Org A', footerText: 'F', coverNote: 'N' }),
      { riskAuto: false },
      null,
    );
    expect(values).toMatchObject({ client: 'Example Client Ltd', subscriptions: ['sub-a', 'sub-b'], cloud: 'GCP', envs: ['prod', 'dev'], team: 'Team A', organization: 'Org A', version: '2.1-draft', footer: 'F', coverNote: 'N', overallRisk: '3' });
    expect(values.reportDate).toEqual(new Date(2026, 11, 2));
    expect(values.scanFrom).toEqual(new Date(2026, 10, 1));
    expect(values.scanTo).toEqual(new Date(2026, 10, 30));
    expect(rawRange).toBeNull();
    expect(customRisk).toBeNull();
  });

  it('subscriptions: one per line, and a comma also separates (older snapshots)', () => {
    expect(subscriptionList('a\r\nb, c\n\n d ')).toEqual(['a', 'b', 'c', 'd']);
  });

  it('risk: the sidecar flag wins, a known label is a tier, empty is "none", anything else is "custom" and is kept', () => {
    expect(metaToDetails(meta({ reportRisk: label }), { riskAuto: true }, null).values.overallRisk).toBe('auto');
    expect(metaToDetails(meta({ reportRisk: '' }), { riskAuto: false }, null).values.overallRisk).toBe('none');
    const custom = metaToDetails(meta({ reportRisk: 'High' }), { riskAuto: false }, null);
    expect(custom.values.overallRisk).toBe('custom');
    expect(custom.customRisk).toBe('High');
  });

  it('a range that is not two dates reads as empty pickers plus the raw text (never silently dropped)', () => {
    const r = metaToDetails(meta({ range: 'November 2026' }), { riskAuto: false }, null);
    expect(r.values.scanFrom).toBeNull();
    expect(r.values.scanTo).toBeNull();
    expect(r.rawRange).toBe('November 2026');
  });
});

describe('detailsPatch: only the edited fields are re-serialised', () => {
  it('an edit of one field touches no other key', () => {
    const m = meta({ range: 'November 2026', reportRisk: 'High', cloud: 'multi-cloud', env: 'prod,staging', subscriptionIds: 'a, b' });
    const p = detailsPatch(m, { client: 'New name' }, label);
    expect(p.meta).toEqual({ client: 'New name' });
    expect(p.ctx).toBeUndefined();
  });

  it('an untouched unparsable range survives an edit of every other field', () => {
    const m = meta({ range: 'Q3 2026 (approx.)' });
    const all = detailsPatch(m, { client: 'a', consultant: 'b', team: 'c', organization: 'd', footer: 'e', coverNote: 'f', version: 'g', cloud: 'AWS', reportDate: new Date(2026, 0, 1), subscriptions: ['x'], envs: ['dev'] }, label);
    expect(all.meta).not.toHaveProperty('range');
    expect({ ...m, ...all.meta }.range).toBe('Q3 2026 (approx.)');
  });

  it('editing one end of the range keeps the other end as stored, even when that end is free text', () => {
    const m = meta({ range: '01/11/2026 - until further notice' });
    const p = detailsPatch(m, { scanFrom: new Date(2026, 9, 5) }, label);
    expect(p.meta.range).toBe('05/10/2026 - until further notice');
    expect(detailsPatch(meta({ range: '' }), { scanTo: new Date(2026, 10, 30) }, label).meta.range).toBe(' - 30/11/2026');
    expect(detailsPatch(meta({ range: '01/11/2026 - 30/11/2026' }), { scanFrom: null, scanTo: null }, label).meta.range).toBe('');
  });

  it('date range round trip: pick both dates, read them back', () => {
    const p = detailsPatch(meta(), { scanFrom: new Date(2026, 10, 1), scanTo: new Date(2026, 10, 28) }, label);
    expect(p.meta.range).toBe('01/11/2026 - 28/11/2026');
    const back = metaToDetails(meta({ range: p.meta.range ?? '' }), { riskAuto: false }, null).values;
    expect(back.scanFrom).toEqual(new Date(2026, 10, 1));
    expect(back.scanTo).toEqual(new Date(2026, 10, 28));
  });

  it('env stages: the chips write in the fixed order and keep stage names the chips do not know', () => {
    expect(unknownEnvs('prod, staging,dev')).toEqual(['staging']);
    expect(detailsPatch(meta({ env: 'dev,staging' }), { envs: ['prod', 'dev'] }, label).meta.env).toBe('prod,dev,staging');
    expect(detailsPatch(meta({ env: '' }), { envs: [] }, label).meta.env).toBe('');
  });

  it('subscriptions are written one per line', () => {
    expect(detailsPatch(meta(), { subscriptions: ['sub-a', 'sub-b'] }, label).meta.subscriptionIds).toBe('sub-a\nsub-b');
  });

  it('risk: automatic remembers the flag and writes the label of the tier the score has now; a tier writes its label; none clears', () => {
    expect(detailsPatch(meta(), { overallRisk: 'auto' }, label)).toEqual({ meta: { reportRisk: label }, ctx: { riskAuto: true } });
    expect(detailsPatch(meta(), { overallRisk: '4' }, label)).toEqual({ meta: { reportRisk: RISK_LABELS[4] }, ctx: { riskAuto: false } });
    expect(detailsPatch(meta({ reportRisk: label }), { overallRisk: 'none' }, label)).toEqual({ meta: { reportRisk: '' }, ctx: { riskAuto: false } });
    // choosing the "custom" row (the stored text itself) changes nothing
    expect(detailsPatch(meta({ reportRisk: 'High' }), { overallRisk: 'custom' }, label)).toEqual({ meta: {} });
  });

  it('the version is free text', () => {
    expect(detailsPatch(meta(), { version: '1.0-draft' }, label).meta.reportVersion).toBe('1.0-draft');
  });
});

describe('cloud: a choice plus free text', () => {
  it('matches the known clouds in any letter case, everything else is "Other"', () => {
    expect(cloudChoice('GCP')).toBe('GCP');
    expect(cloudChoice('multi-cloud')).toBe('Multi-Cloud');
    expect(cloudChoice('')).toBe('');
    expect(cloudChoice('Oracle Cloud')).toBe('Other');
    expect(cloudChoice('other')).toBe('Other');
    expect(cloudIsFreeText('Oracle Cloud')).toBe(true);
    expect(cloudIsFreeText('AWS')).toBe(false);
    expect(cloudIsFreeText('')).toBe(false);
  });
});
