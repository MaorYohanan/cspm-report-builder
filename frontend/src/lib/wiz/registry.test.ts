// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as mockRegistry from '../../mocks/wiz';
import { WIZ_FILTER_CAPS, WIZ_QUERY_TYPES, WIZ_QUERY_TYPE_BY_ID, bulkDefaultsFor, wizSeverityValue, wizTypesFor } from './registry';
import { WIZ_QUERY_TYPE_IDS } from './types';

describe('the registry moved to lib/wiz and `mocks/wiz` re-exports it unchanged', () => {
  it('lists the 12 types in the backend order', () => {
    expect(WIZ_QUERY_TYPES.map((t) => t.id)).toEqual([...WIZ_QUERY_TYPE_IDS]);
    expect(WIZ_QUERY_TYPE_BY_ID.size).toBe(12);
  });

  it('is the very same objects through mocks/wiz (existing imports keep working)', () => {
    expect(mockRegistry.WIZ_QUERY_TYPES).toBe(WIZ_QUERY_TYPES);
    expect(mockRegistry.WIZ_FILTER_CAPS).toBe(WIZ_FILTER_CAPS);
    expect(mockRegistry.bulkDefaultsFor).toBe(bulkDefaultsFor);
    expect(mockRegistry.wizTypesFor).toBe(wizTypesFor);
    expect(mockRegistry.wizSeverityValue).toBe(wizSeverityValue);
    expect(mockRegistry.WIZ_PRESETS.length).toBeGreaterThan(0); // the demo seed stays in mocks
  });
});

/** `build_bulk_filter` (backend/services/wiz_service.py): severity CRITICAL + HIGH where the type has one; status OPEN + IN_PROGRESS, CSPM result FAIL, nothing for EAPM / NEXP / SSC. */
describe('bulkDefaultsFor = the fixed server-side bulk filter (plan A8: EAPM has NO status)', () => {
  const TOP = ['CRITICAL', 'HIGH'];
  const OPEN = ['OPEN', 'IN_PROGRESS'];
  const expected: Record<string, { severities: string[]; statuses: string[] }> = {
    issues: { severities: TOP, statuses: OPEN },
    configurationFindings: { severities: TOP, statuses: ['FAIL'] },
    vulnerabilityFindings: { severities: TOP, statuses: OPEN },
    hostConfigurationRuleAssessments: { severities: TOP, statuses: OPEN },
    dataFindingsV2: { severities: TOP, statuses: OPEN },
    secretInstances: { severities: TOP, statuses: OPEN },
    excessiveAccessFindings: { severities: TOP, statuses: [] },
    networkExposures: { severities: [], statuses: [] },
    inventoryFindings: { severities: TOP, statuses: OPEN },
    endOfLifeFindings: { severities: TOP, statuses: OPEN },
    softwareSupplyChainFindings: { severities: TOP, statuses: OPEN },
    malwareFindings: { severities: TOP, statuses: OPEN },
  };
  for (const id of WIZ_QUERY_TYPE_IDS) {
    it(id, () => {
      expect(bulkDefaultsFor(id)).toEqual(expected[id]);
    });
  }

  it('agrees with the Python source of truth on which types get a status / severity filter', () => {
    const src = readFileSync(resolve(process.cwd(), '..', 'backend', 'services', 'wiz_service.py'), 'utf-8');
    const body = /def build_bulk_filter[\s\S]*?# ── Subscription scope/.exec(src)?.[0] ?? '';
    expect(body).toContain('filter_by["result"] = ["FAIL"]');
    expect(body).toContain('elif query_type in ("networkExposures", "excessiveAccessFindings"):'); // the two types with no status in the bulk filter
    expect(body).toContain('elif query_type in ("malwareFindings", "softwareSupplyChainFindings"):'); // SSC: wrapped severity + status
    expect(body).toContain('filter_by["status"] = ["OPEN", "IN_PROGRESS"]');
  });
});
