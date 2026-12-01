import { l } from './l10n';
import type { WizQueryType, WizQueryTypeId } from './types';

type Flags = Pick<WizQueryType, 'availableInManual' | 'availableInBulk' | 'pipeline' | 'findById' | 'ignoreInWiz' | 'supportsPath'>;
const flags = (over: Partial<Flags> = {}): Flags => ({ availableInManual: true, availableInBulk: true, pipeline: true, findById: true, ignoreInWiz: false, supportsPath: false, ...over });

/**
 * THE Wiz query-type registry (gap G5): one list drives the manual dropdown, the bulk stages, the pipeline scan
 * (G6: choose types per scan), find-by-id, the "ignore in Wiz" action and the path field of filter rules.
 * Every selector must derive from this array, never from a hard-coded list.
 */
export const WIZ_QUERY_TYPES: readonly WizQueryType[] = [
  { id: 'issues', label: l('בעיות (Issues)', 'Issues'), category: 'CSPM', ...flags({ ignoreInWiz: true }) },
  { id: 'configurationFindings', label: l('ממצאי תצורה', 'Configuration findings'), category: 'CSPM', ...flags({ ignoreInWiz: true }) },
  { id: 'vulnerabilityFindings', label: l('ממצאי חולשות', 'Vulnerability findings'), category: 'VULN', ...flags({ ignoreInWiz: true, supportsPath: true }) },
  { id: 'hostConfigurationRuleAssessments', label: l('תצורת שרתים (Host)', 'Host configuration assessments'), category: 'HSPM', ...flags({ ignoreInWiz: true }) },
  { id: 'dataFindingsV2', label: l('ממצאי נתונים רגישים', 'Data findings'), category: 'DSPM', ...flags({ ignoreInWiz: true }) },
  { id: 'secretInstances', label: l('מופעי סודות', 'Secret instances'), category: 'SECR', ...flags({ supportsPath: true }) },
  { id: 'excessiveAccessFindings', label: l('גישה עודפת', 'Excessive access findings'), category: 'EAPM', ...flags() },
  { id: 'networkExposures', label: l('חשיפות רשת', 'Network exposures'), category: 'CSPM', ...flags({ findById: false }) },
  { id: 'inventoryFindings', label: l('ממצאי מלאי', 'Inventory findings'), category: 'CSPM', ...flags({ findById: false }) },
  { id: 'endOfLifeFindings', label: l('סוף חיים (EOL)', 'End-of-life findings'), category: 'EOLM', ...flags() },
  { id: 'softwareSupplyChainFindings', label: l('שרשרת אספקת תוכנה', 'Software supply chain findings'), category: 'VULN', ...flags({ supportsPath: true }) },
  { id: 'malwareFindings', label: l('תוכנות זדוניות', 'Malware findings'), category: 'VULN', ...flags({ supportsPath: true }) },
];

export const WIZ_QUERY_TYPE_BY_ID: ReadonlyMap<WizQueryTypeId, WizQueryType> = new Map(WIZ_QUERY_TYPES.map((t) => [t.id, t]));

/** Types offered by a given selector (the single place that interprets the capability flags). */
export function wizTypesFor(selector: 'manual' | 'bulk' | 'pipeline' | 'findById' | 'ignoreInWiz' | 'path'): WizQueryType[] {
  const key = { manual: 'availableInManual', bulk: 'availableInBulk', pipeline: 'pipeline', findById: 'findById', ignoreInWiz: 'ignoreInWiz', path: 'supportsPath' } as const;
  return WIZ_QUERY_TYPES.filter((t) => t[key[selector]]);
}

/** Saved presets of the filtered-query mode. */
export interface WizPreset {
  id: string;
  name: string;
  types: WizQueryTypeId[];
  severities: string[];
  subscription: string;
}

export const WIZ_PRESETS: readonly WizPreset[] = [
  { id: 'preset-1', name: 'קריטי וגבוה בייצור', types: ['issues', 'configurationFindings'], severities: ['critical', 'high'], subscription: 'acme-prod' },
  { id: 'preset-2', name: 'חולשות פתוחות בקונטיינרים', types: ['vulnerabilityFindings'], severities: ['critical', 'high', 'medium'], subscription: 'acme-prod' },
  { id: 'preset-3', name: 'סודות בכל המאגרים', types: ['secretInstances'], severities: ['critical', 'high', 'medium', 'low'], subscription: 'acme-prod' },
];

