import type { WizPreset } from '../lib/wiz/registry';
import type { WizQueryTypeId } from '../lib/wiz/types';

/**
 * The Wiz query-type registry moved to `lib/wiz/registry.ts` (Phase 6 Foundation: the pure import library and the live data layer need it
 * and may not import `mocks/`). This module re-exports it unchanged so the existing imports and tests keep working; only the demo preset seed lives here.
 */
export {
  WIZ_QUERY_TYPES,
  WIZ_QUERY_TYPE_BY_ID,
  WIZ_DYNAMIC_CATEGORY,
  WIZ_UNSCOPED,
  WIZ_FILTER_CAPS,
  WIZ_PRESETS_KEY,
  WIZ_LIMITS,
  wizTypesFor,
  wizSeverityValue,
  bulkDefaultsFor,
  type WizFilterCaps,
  type WizFilterKind,
  type WizPreset,
} from '../lib/wiz/registry';

const preset = (name: string, queryType: WizQueryTypeId, subscription: string, severity: string[], status: string[], limit = '10'): WizPreset => ({
  name,
  queryType,
  project: '',
  projectId: '',
  subscription,
  severity,
  status,
  limit,
});

/** Seed shown while the browser has no `cspm_wizi_presets` yet (a demo; real users start with an empty list). */
export const WIZ_PRESETS: readonly WizPreset[] = [
  preset('קריטי וגבוה בייצור', 'issues', 'acme-prod', ['CRITICAL', 'HIGH'], ['OPEN', 'IN_PROGRESS']),
  preset('חולשות פתוחות בקונטיינרים', 'vulnerabilityFindings', 'acme-prod', ['CRITICAL', 'HIGH', 'MEDIUM'], ['OPEN'], '50'),
  preset('סודות בכל המאגרים', 'secretInstances', 'acme-prod', ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'], ['OPEN'], '100'),
];

