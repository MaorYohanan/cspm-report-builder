import type { WizL10n, WizQueryType, WizQueryTypeId, WizSeverity } from './types';

const l = (he: string, en: string): WizL10n => ({ he, en });

type Flags = Pick<WizQueryType, 'availableInManual' | 'availableInBulk' | 'pipeline' | 'findById' | 'ignoreInWiz' | 'supportsPath'>;
const flags = (over: Partial<Flags> = {}): Flags => ({ availableInManual: true, availableInBulk: true, pipeline: true, findById: true, ignoreInWiz: false, supportsPath: false, ...over });

/**
 * THE Wiz query-type registry (gap G5): one list drives the manual dropdown, the bulk stages, the pipeline scan
 * (G6: choose types per scan), find-by-id, the "ignore in Wiz" action and the path field of filter rules.
 * Every selector must derive from this array, never from a hard-coded list.
 *
 * Capability flags come from the backend, not from guesses (corrections 2026-12-01, audit B):
 *  - `category` = `_QUERY_TYPE_TO_CAT` in static/js/src/wizi.js (and `exclude_matching.QUERY_TYPE_TO_CAT`). `issues` is
 *    DYNAMIC there (`mapWiziCategory` reads the entity of each issue): `CSPM` below is only the fallback, see `WIZ_DYNAMIC_CATEGORY`.
 *  - `ignoreInWiz` = `issues` + `_PATCH_IGNORE` + `_FLAT_IGNORE` in backend/routes/wiz.py (10 types). Not networkExposures
 *    (answers notSupported) and not malwareFindings (rejected with 400).
 *  - `supportsPath` = types whose node carries a path: secretInstances (`path`) and malwareFindings (`fileDetails.path`).
 *  - `findById`: the by-id route tries ALL 12 types (wiz.py `queries` list).
 */
export const WIZ_QUERY_TYPES: readonly WizQueryType[] = [
  { id: 'issues', label: l('בעיות (Issues)', 'Issues'), category: 'CSPM', ...flags({ ignoreInWiz: true }) },
  { id: 'configurationFindings', label: l('ממצאי תצורה', 'Configuration findings'), category: 'CSPM', ...flags({ ignoreInWiz: true }) },
  { id: 'vulnerabilityFindings', label: l('ממצאי חולשות', 'Vulnerability findings'), category: 'VULN', ...flags({ ignoreInWiz: true }) },
  { id: 'hostConfigurationRuleAssessments', label: l('תצורת שרתים (Host)', 'Host configuration assessments'), category: 'HSPM', ...flags({ ignoreInWiz: true }) },
  { id: 'dataFindingsV2', label: l('ממצאי נתונים רגישים', 'Data findings'), category: 'DSPM', ...flags({ ignoreInWiz: true }) },
  { id: 'secretInstances', label: l('מופעי סודות', 'Secret instances'), category: 'SECR', ...flags({ ignoreInWiz: true, supportsPath: true }) },
  { id: 'excessiveAccessFindings', label: l('גישה עודפת', 'Excessive access findings'), category: 'EAPM', ...flags({ ignoreInWiz: true }) },
  { id: 'networkExposures', label: l('חשיפות רשת', 'Network exposures'), category: 'NEXP', ...flags() },
  { id: 'inventoryFindings', label: l('ממצאי מלאי', 'Inventory findings'), category: 'EOLM', ...flags({ ignoreInWiz: true }) },
  { id: 'endOfLifeFindings', label: l('סוף חיים (EOL)', 'End-of-life findings'), category: 'EOLM', ...flags({ ignoreInWiz: true }) },
  { id: 'softwareSupplyChainFindings', label: l('שרשרת אספקת תוכנה', 'Software supply chain findings'), category: 'EOLM', ...flags({ ignoreInWiz: true }) },
  { id: 'malwareFindings', label: l('תוכנות זדוניות', 'Malware findings'), category: 'HSPM', ...flags({ supportsPath: true }) },
];

export const WIZ_QUERY_TYPE_BY_ID: ReadonlyMap<WizQueryTypeId, WizQueryType> = new Map(WIZ_QUERY_TYPES.map((t) => [t.id, t]));

/** Types whose category is resolved per finding at import time (`issues`: KSPM / DSPM / NEXP / EAPM / HSPM / SECR / CSPM). */
export const WIZ_DYNAMIC_CATEGORY: ReadonlySet<WizQueryTypeId> = new Set<WizQueryTypeId>(['issues']);

/** Types in which this query cannot be narrowed to a subscription in Wiz (the filter has no subscription field). */
export const WIZ_UNSCOPED: ReadonlySet<WizQueryTypeId> = new Set<WizQueryTypeId>(['softwareSupplyChainFindings']);

/** Types offered by a given selector (the single place that interprets the capability flags). */
export function wizTypesFor(selector: 'manual' | 'bulk' | 'pipeline' | 'findById' | 'ignoreInWiz' | 'path'): WizQueryType[] {
  const key = { manual: 'availableInManual', bulk: 'availableInBulk', pipeline: 'pipeline', findById: 'findById', ignoreInWiz: 'ignoreInWiz', path: 'supportsPath' } as const;
  return WIZ_QUERY_TYPES.filter((t) => t[key[selector]]);
}

/* ------------------------------------------------------------------ per-type filter capabilities */
const SEV = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
const STATUS = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'] as const;
const RESULT = ['PASS', 'FAIL', 'ERROR', 'NOT_ASSESSED'] as const;
const TOP = ['CRITICAL', 'HIGH'] as const;

export type WizFilterKind = 'status' | 'result' | 'none';

/**
 * What the Wiz filter of one query type accepts (legacy `wiziSeverityOptions` / `wiziStatusOptions` and the branches of
 * `api_wizi_issues`). Values are the Wiz enum strings, exactly what a legacy preset stores.
 *  - `statusKind: 'result'` is CSPM: the route sends `status` as `result` (PASS / FAIL / ERROR / NOT_ASSESSED, default FAIL).
 *  - `none` (severity or status): Wiz returns 400 when the filter is sent (software supply chain), or the route ignores it
 *    (network exposures), so the controls are disabled with the reason.
 */
export interface WizFilterCaps {
  severities: readonly string[];
  statusKind: WizFilterKind;
  statuses: readonly string[];
  defaultSeverities: readonly string[];
  defaultStatuses: readonly string[];
}

const caps = (severities: readonly string[], over: Partial<WizFilterCaps> = {}): WizFilterCaps => ({
  severities,
  statusKind: 'status',
  statuses: STATUS,
  defaultSeverities: severities.length > 0 ? TOP : [],
  defaultStatuses: ['OPEN'],
  ...over,
});

export const WIZ_FILTER_CAPS: Readonly<Record<WizQueryTypeId, WizFilterCaps>> = {
  issues: caps([...SEV, 'INFORMATIONAL'], { defaultStatuses: ['OPEN', 'IN_PROGRESS'] }),
  configurationFindings: caps([...SEV, 'NONE'], { statusKind: 'result', statuses: RESULT, defaultStatuses: ['FAIL'] }),
  vulnerabilityFindings: caps([...SEV, 'NONE']),
  hostConfigurationRuleAssessments: caps([...SEV, 'INFORMATIONAL']),
  dataFindingsV2: caps([...SEV, 'INFO']),
  secretInstances: caps([...SEV, 'INFORMATIONAL']),
  excessiveAccessFindings: caps(SEV),
  networkExposures: caps([], { statusKind: 'none', statuses: [], defaultStatuses: [] }),
  inventoryFindings: caps([...SEV, 'INFORMATIONAL']),
  endOfLifeFindings: caps([...SEV, 'INFORMATIONAL'], { defaultSeverities: ['CRITICAL', 'HIGH', 'MEDIUM'] }),
  softwareSupplyChainFindings: caps([], { statusKind: 'none', statuses: [], defaultStatuses: [] }),
  malwareFindings: caps([...SEV, 'INFORMATIONAL']),
};

const INFO_VALUES = ['INFORMATIONAL', 'NONE', 'INFO'];

/** The Wiz severity string of a severity for one type (`info` maps to that type's INFORMATIONAL / NONE / INFO), or null when the type has no severity filter. */
export function wizSeverityValue(typeId: WizQueryTypeId, severity: WizSeverity): string | null {
  const c = WIZ_FILTER_CAPS[typeId];
  if (c.severities.length === 0) return null;
  if (severity === 'info') return c.severities.find((v) => INFO_VALUES.includes(v)) ?? 'LOW';
  return severity.toUpperCase();
}

/**
 * What the bulk run asks Wiz for = `build_bulk_filter` (backend/services/wiz_service.py), the fixed server-side filter of `bulk-fetch-single`:
 *  - severity CRITICAL + HIGH for every type that has a severity filter (none for network exposures);
 *  - status OPEN + IN_PROGRESS for the `status` types; CSPM sends result FAIL; excessive access sends NO status (every such finding is open
 *    already: the legacy mock's OPEN + IN_PROGRESS was wrong, plan A8); network exposures sends none.
 *  - software supply chain: the bulk filter sends CRITICAL + HIGH and OPEN + IN_PROGRESS as `{equals}` wrappers (verified against Wiz 2026-12-07),
 *    while the single-query controls stay disabled for it (`WIZ_FILTER_CAPS`).
 */
export function bulkDefaultsFor(typeId: WizQueryTypeId): { severities: readonly string[]; statuses: readonly string[] } {
  if (typeId === 'softwareSupplyChainFindings') return { severities: TOP, statuses: ['OPEN', 'IN_PROGRESS'] };
  const c = WIZ_FILTER_CAPS[typeId];
  const statuses = typeId === 'excessiveAccessFindings' ? [] : c.statusKind === 'result' ? ['FAIL'] : c.statusKind === 'status' ? ['OPEN', 'IN_PROGRESS'] : [];
  return { severities: c.severities.length > 0 ? TOP : [], statuses };
}

/* ------------------------------------------------------------------ presets */
/**
 * A saved filtered query in the LEGACY shape: localStorage key `cspm_wizi_presets` holds an array of these
 * (static/js/src/wizi.js "Wizi query presets"). `project` / `projectId` are legacy fields this UI does not edit (they are
 * kept as they are); `subscription` is the typed text; the picked ids are never stored (a loaded preset is free text).
 */
export interface WizPreset {
  name: string;
  queryType: WizQueryTypeId;
  project: string;
  projectId: string;
  subscription: string;
  severity: string[];
  status: string[];
  limit: string;
}

export const WIZ_PRESETS_KEY = 'cspm_wizi_presets';
export const WIZ_LIMITS = ['10', '50', '100', '200', '500'] as const;
