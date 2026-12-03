import { exclusionOf } from './filters';
import { itemCategory, itemNamespace, itemPaths, itemResourceName, itemRuleId, itemSubscriptionName, itemTitle, mapWiziSeverity } from './extract';
import { WIZ_QUERY_TYPE_BY_ID } from './registry';
import type { WizDetail, WizItem, WizNode, WizQueryTypeId, WizRowView, WizRuleInput, WizSeverity } from './types';

/**
 * Pure derivation of the result-table row (`WizRowView`) from a RAW Wiz item (Phase 6, package S1). Everything is read through the extractors of `extract.ts`
 * (the same ones the filters and the builders read), nothing is invented: a field the node lacks is `''` / undefined. No React, no mocks, no API.
 *
 * Exclusion (decision D2): `exclusionOf` of `filters.ts` decides, with the REAL category of the node, for the query AND the bulk path alike. A by-id row is
 * never filtered: build it with `rules` omitted (or `byId: true`) and its `exclusion` is `null`.
 */

type Obj = { [field: string]: unknown };
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const first = (...values: unknown[]): string => {
  for (const v of values) if (typeof v === 'string' && v) return v;
  return '';
};

/** The first date field of the node that parses, as an ISO instant; `''` when there is none. */
function createdAtOf(node: WizNode): string {
  for (const key of ['createdAt', 'analyzedAt', 'firstDetectedAt', 'lastDetectedAt', 'updatedAt']) {
    const raw = str(node[key]);
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  return '';
}

const REMEDIATIONS: ReadonlySet<string> = new Set(['DELETE_PRINCIPAL', 'DETACH_POLICY', 'REPLACE_POLICY']);

/**
 * Severity as the finding will get it. Network exposures carry no severity: the builder derives it from the source range (`0.0.0.0` = high, else medium), so the
 * row shows the same value instead of the generic default.
 */
function severityOf(node: WizNode, queryType: WizQueryTypeId): WizSeverity {
  if (queryType === 'networkExposures') return str(node.sourceIpRange).includes('0.0.0.0') ? 'high' : 'medium';
  return mapWiziSeverity(node.severity);
}

function cloudOf(node: WizNode): string {
  const res = obj(node.resource);
  const snap = obj(node.entitySnapshot);
  const account = obj(res.subscription ?? res.cloudAccount ?? node.cloudAccount);
  return first(snap.cloudPlatform, res.cloudPlatform, node.cloudPlatform, account.cloudProvider);
}

function regionOf(node: WizNode): string {
  return first(obj(node.entitySnapshot).region, obj(node.resource).region);
}

/** The type-specific facts of a row (the "detail line"). Only what the node really carries. */
export function detailsOf(node: WizNode, queryType: WizQueryTypeId): WizDetail[] {
  const out: WizDetail[] = [];
  const add = (key: WizDetail['key'], value: string): void => {
    if (value) out.push({ key, value });
  };
  switch (queryType) {
    case 'vulnerabilityFindings': {
      if (node.score != null && node.score !== '') add('cvss', String(node.score));
      out.push({ key: 'exploit', value: node.hasExploit ? 'yes' : 'no' });
      out.push({ key: 'fix', value: node.hasFix ? 'yes' : 'no' });
      add('fixedVersion', str(node.fixedVersion));
      add('package', [str(node.detailedName), str(node.version)].filter(Boolean).join(' '));
      break;
    }
    case 'configurationFindings':
      add('result', str(node.result));
      add('region', regionOf(node));
      add('cloud', cloudOf(node));
      break;
    case 'excessiveAccessFindings': {
      add('principal', str(obj(obj(node.principal).graphEntity).name));
      const remediation = str(node.remediationType);
      if (REMEDIATIONS.has(remediation)) add('remediation', remediation);
      break;
    }
    case 'networkExposures':
      add('portRange', str(node.portRange));
      break;
    case 'endOfLifeFindings':
      add('package', [first(node.detailedName, obj(node.technology).name), first(node.version, obj(node.technology).version)].filter(Boolean).join(' '));
      break;
    case 'dataFindingsV2':
      add('classifier', str(obj(node.dataClassifier).name));
      break;
    case 'secretInstances':
    case 'malwareFindings':
      add('path', itemPaths(node)[0] ?? '');
      break;
    case 'softwareSupplyChainFindings':
      add('package', [str(node.packageName), str(node.packageVersion)].filter(Boolean).join(' '));
      break;
    case 'inventoryFindings':
    case 'hostConfigurationRuleAssessments':
      add('region', regionOf(node));
      add('cloud', cloudOf(node));
      break;
    default: // issues
      add('region', regionOf(node));
      add('cloud', cloudOf(node));
  }
  return out;
}

export interface RowViewOptions {
  /** The user rules (inactive ones are ignored). Omitted = no rule applies; the built-in filter still does, unless `byId`. */
  rules?: readonly WizRuleInput[];
  /** By-id rows are imported as Wiz returns them: nothing is flagged. */
  byId?: boolean;
  /** Position in the fetch, the fallback id of a node that has none (Wiz nodes always have one). */
  index?: number;
}

/** One table row of one raw item. */
export function buildRowView(item: WizItem, options: RowViewOptions = {}): WizRowView {
  const { node, queryType } = item;
  const active = (options.rules ?? []).filter((r) => r.active);
  const why = options.byId === true ? null : exclusionOf(item, active);
  const result = str(node.result);
  const path = itemPaths(node)[0];
  const namespace = itemNamespace(node, queryType);
  const principal = str(obj(obj(node.principal).graphEntity).name);
  const remediation = str(node.remediationType);
  const nodeId = typeof node.id === 'string' ? node.id : '';
  return {
    id: nodeId || `${queryType}#${options.index ?? 0}`,
    typeId: queryType,
    title: itemTitle(node, queryType),
    severity: severityOf(node, queryType),
    status: str(node.status),
    ...(result ? { result } : {}),
    category: itemCategory(node, queryType),
    resource: itemResourceName(node, queryType) ?? '',
    subscription: itemSubscriptionName(node, queryType),
    ...(path ? { path } : {}),
    ...(namespace ? { namespace } : {}),
    ...(principal ? { principal } : {}),
    ...(remediation ? { remediation } : {}),
    ruleId: itemRuleId(node, queryType) ?? '',
    createdAt: createdAtOf(node),
    details: detailsOf(node, queryType),
    exclusion: why?.reason ?? null,
    item,
  };
}

/** Rows of a list of items, in order. */
export function buildRowViews(items: readonly WizItem[], options: Omit<RowViewOptions, 'index'> = {}): WizRowView[] {
  return items.map((item, index) => buildRowView(item, { ...options, index }));
}

/** Items of the nodes of ONE query type (what a fetch returns). */
export const itemsOf = (queryType: WizQueryTypeId, nodes: readonly WizNode[]): WizItem[] => nodes.map((node) => ({ queryType, node }));

/** Can this row be ignored in Wiz? The registry decides (never network exposures or malware). */
export const canIgnoreInWiz = (typeId: WizQueryTypeId): boolean => WIZ_QUERY_TYPE_BY_ID.get(typeId)?.ignoreInWiz === true;

/** Counts of the excluded rows by reason (the footer / summary of a result list). */
export function countExcluded(rows: readonly Pick<WizRowView, 'exclusion'>[]): { rule: number; builtin: number } {
  const out = { rule: 0, builtin: 0 };
  for (const r of rows) {
    if (r.exclusion === 'rule') out.rule += 1;
    else if (r.exclusion === 'builtin') out.builtin += 1;
  }
  return out;
}
