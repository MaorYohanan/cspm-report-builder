import { itemNamespace as legacyItemNamespace } from '@legacy/pod-namespace.js';
import { splitServiceAccountName } from '@legacy/template-fill.js';
import { WIZ_QUERY_TYPE_BY_ID } from './registry';
import type { WizCategory, WizNode, WizQueryTypeId, WizSeverity } from './types';

/**
 * Faithful ports of the legacy RAW-node extractors of `static/js/src/wizi.js` (Phase 6, P1a). Every function takes the raw node exactly as the
 * backend relays it and the query type it came from (the `qt` of every legacy helper), reads it defensively (Wiz sends `null` for many fields) and
 * never throws. Python twins (cross-checked by `extract.test.ts` against a generated oracle): `backend/services/exclude_matching.py`.
 *
 * Deliberate, harmless differences from the legacy JS (they cannot change what any caller does, all callers test truthiness):
 *  - every string result is a real `string` (a legacy `undefined` / `null` title is `''`; a non-string value is read as absent), like the Python twin;
 *  - `itemResourceName` answers `null` instead of `''`.
 */

type Obj = { [field: string]: unknown };

/** An object field, else `{}` (legacy `x || {}`; an array or a string behaves like `{}` for every property read). */
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {});
/** A string value, else `''`. */
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** Legacy `a || b || ...` over strings: the first non-empty one, else `''`. */
const first = (...values: unknown[]): string => {
  for (const v of values) if (typeof v === 'string' && v) return v;
  return '';
};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/* ------------------------------------------------------------------ severity and category */

/** `mapWiziSeverity` (wizi.js 464): Wiz severity -> the report severity; unknown or empty = `medium`. */
export function mapWiziSeverity(severity: unknown): WizSeverity {
  const map: Record<string, WizSeverity> = { CRITICAL: 'critical', HIGH: 'high', MEDIUM: 'medium', LOW: 'low', INFORMATIONAL: 'info', INFO: 'info', NONE: 'info' };
  return map[str(severity).toUpperCase()] ?? 'medium';
}

/** `mapWiziCategory` (wizi.js 469): the category of an `issues` node from its `entitySnapshot`. Order of the tests matters (first hit wins). */
export function mapWiziCategory(entity: unknown): WizCategory {
  if (!entity) return 'CSPM';
  const e = obj(entity);
  const t = str(e.type).toLowerCase();
  const nt = str(e.nativeType).toLowerCase();
  if (t.includes('kubernetes') || nt.includes('k8s') || nt.includes('kube')) return 'KSPM';
  if (t.includes('database') || t.includes('storage') || nt.includes('rds') || nt.includes('s3')) return 'DSPM';
  if (t.includes('network') || t.includes('firewall') || t.includes('security_group') || nt.includes('securitygroup')) return 'NEXP';
  if (t.includes('iam') || t.includes('role') || t.includes('policy') || nt.includes('iam')) return 'EAPM';
  if (t.includes('virtual_machine') || t.includes('host') || nt.includes('ec2') || nt.includes('vm')) return 'HSPM';
  if (t.includes('secret') || nt.includes('secret')) return 'SECR';
  return 'CSPM';
}

/**
 * `_resolveItemCategory` (wizi.js 38) = `exclude_matching.item_category`: the category a raw node gets at import. `issues` is DYNAMIC (`mapWiziCategory` of its
 * `entitySnapshot`); every other type is the fixed `_QUERY_TYPE_TO_CAT` (= `category` of the registry; an unknown type is `CSPM`).
 */
export function itemCategory(node: WizNode, queryType: WizQueryTypeId): WizCategory {
  if (queryType === 'issues') return mapWiziCategory(obj(node).entitySnapshot ?? {});
  return WIZ_QUERY_TYPE_BY_ID.get(queryType)?.category ?? 'CSPM';
}

/* ------------------------------------------------------------------ title, rule id, dedupe key */

/** `getWiziItemTitle` (wizi.js 1853) = `exclude_matching.item_title`: the title the finding gets / the text title rules and the dedupe match. */
export function itemTitle(node: WizNode, queryType: WizQueryTypeId): string {
  const item = obj(node);
  switch (queryType) {
    case 'issues': {
      const rules = list(item.sourceRules);
      return rules.length ? str(obj(rules[0]).name) : str(item.description);
    }
    case 'configurationFindings':
    case 'hostConfigurationRuleAssessments':
    case 'inventoryFindings':
      return first(obj(item.rule).name, item.name);
    case 'endOfLifeFindings': {
      const asset = obj(item.vulnerableAsset);
      const tech = obj(item.technology);
      const res = obj(item.resource);
      let label = first(item.detailedName, tech.name, item.name);
      if (!item.detailedName && tech.version) label += ' ' + String(tech.version);
      const resourceName = first(asset.name, res.name);
      return label + (resourceName ? ' — ' + resourceName : '');
    }
    case 'softwareSupplyChainFindings': {
      const pkgName = first(item.packageName, item.name);
      const pkgVer = str(item.packageVersion);
      const resName = str(obj(item.resource).name);
      return pkgName + (pkgVer ? ' ' + pkgVer : '') + (resName ? ' — ' + resName : '');
    }
    case 'vulnerabilityFindings':
      return first(item.name, item.detailedName);
    case 'dataFindingsV2':
      return first(item.name, obj(item.dataClassifier).name);
    case 'secretInstances':
      return first(item.name, obj(item.rule).name);
    case 'excessiveAccessFindings':
      return str(item.name);
    case 'networkExposures':
      // Legacy writes "undefined" for a node without an id; the Python twin writes ''. Real nodes always have an id.
      return 'Network Exposure — ' + (first(obj(item.exposedEntity).name) || (item.id == null ? '' : String(item.id)));
    default:
      return str(item.name);
  }
}

/**
 * `getWiziRuleId` (wizi.js 1886): the key rule-id groups consolidate on (one finding per rule, all resources listed). `null` = the node has no rule id
 * (the pipeline then gives it a group of its own). NOT the same as `pipeline._extract_rule_id` (that one falls back to the node id and sorts EOL / SSC differently).
 */
export function itemRuleId(node: WizNode, queryType: WizQueryTypeId): string | null {
  const item = obj(node);
  switch (queryType) {
    case 'issues': {
      const rules = list(item.sourceRules);
      if (!rules.length) return null;
      const r = obj(rules[0]);
      return first(r.id, r.shortId, r.name) || null;
    }
    case 'configurationFindings':
    case 'hostConfigurationRuleAssessments':
    case 'inventoryFindings': {
      const r = obj(item.rule);
      return first(r.id, r.shortId, r.shortName, r.externalId) || null;
    }
    case 'vulnerabilityFindings':
      return first(item.name, item.detailedName) || null;
    case 'dataFindingsV2': {
      const c = obj(item.dataClassifier);
      return first(c.id, c.name) || null;
    }
    case 'secretInstances':
      return first(item.name, obj(item.rule).name, item.type) || null;
    case 'excessiveAccessFindings':
      return first(item.name) || null;
    case 'endOfLifeFindings': {
      const tech = obj(item.technology);
      const name = first(item.detailedName, tech.name, item.name);
      const version = first(item.version, tech.version);
      return name + (version ? '@' + version : '');
    }
    case 'softwareSupplyChainFindings':
      return first(item.packageName, item.name) + (item.packageVersion ? '@' + String(item.packageVersion) : '');
    case 'networkExposures':
      // Legacy concatenates the raw values: a node without a `type` gives "undefined_..." (kept; real nodes always have a type).
      return String(item.type) + '_' + (first(item.portRange) || 'any');
    default:
      return null;
  }
}

/** `getItemDedupeKey` (wizi.js 1964): the lower-cased title, or `null` when the node has none. */
export function dedupeKey(node: WizNode, queryType: WizQueryTypeId): string | null {
  const title = itemTitle(node, queryType);
  return title ? title.toLowerCase() : null;
}

/** `getFindingDedupeKey` (wizi.js 1960): the key an EXISTING finding is indexed under. */
export function findingDedupeKey(finding: { title?: unknown }): string {
  return str(finding.title).toLowerCase();
}

/* ------------------------------------------------------------------ resource, subscription, paths, namespace */

/**
 * `extractResourceName` (wizi.js 2056) = `exclude_matching.item_resource`: the resource / entity name (what resource rules match), `null` when there is none.
 * A service-account principal stays the FULL name here (rules match on it); see `listedResourceName` for the form that is listed in the finding.
 */
export function itemResourceName(node: WizNode, queryType: WizQueryTypeId): string | null {
  const item = obj(node);
  switch (queryType) {
    case 'issues':
      return str(obj(item.entitySnapshot).name) || null;
    case 'configurationFindings':
    case 'hostConfigurationRuleAssessments':
    case 'inventoryFindings':
      return str(obj(item.resource).name) || null;
    case 'vulnerabilityFindings': {
      const asset = str(obj(item.vulnerableAsset).name);
      if (asset) return asset;
      const dn = str(item.detailedName);
      const onIdx = dn.lastIndexOf(' on ');
      if (onIdx > 0) return dn.substring(onIdx + 4) || null;
      const projects = list(item.projects).map((p) => str(obj(p).name)).filter(Boolean);
      return projects[0] ?? null;
    }
    case 'dataFindingsV2':
      return str(obj(item.graphEntity).name) || null;
    case 'secretInstances':
      return str(obj(item.resource).name) || null;
    case 'excessiveAccessFindings':
      return str(obj(obj(item.principal).graphEntity).name) || null;
    case 'endOfLifeFindings':
      return first(obj(item.vulnerableAsset).name, obj(item.resource).name) || null;
    case 'softwareSupplyChainFindings':
      return str(obj(item.resource).name) || null;
    case 'networkExposures':
      return str(obj(item.exposedEntity).name) || null;
    default:
      return null;
  }
}

/** `listedResourceName` (wizi.js 2122): the name as it is listed in the finding's resource line (an EAPM service account by its email, so full-path and bare forms merge). */
export function listedResourceName(name: string | null | undefined, queryType: WizQueryTypeId): string | null | undefined {
  if (name && queryType === 'excessiveAccessFindings') {
    const sa = splitServiceAccountName(name);
    if (sa) return sa.email;
  }
  return name;
}

/** `extractListedResourceName` (wizi.js 2130). */
export function itemListedResourceName(node: WizNode, queryType: WizQueryTypeId): string | null {
  return listedResourceName(itemResourceName(node, queryType), queryType) ?? null;
}

/** `getNodeSubscriptionName` (wizi.js 1068): the subscription / account name of a node, `''` when it has none (the legacy function has no malware branch: `''`). */
export function itemSubscriptionName(node: WizNode, queryType: WizQueryTypeId): string {
  const item = obj(node);
  switch (queryType) {
    case 'issues':
      return str(obj(item.entitySnapshot).subscriptionName);
    case 'endOfLifeFindings': {
      const res = obj(item.resource);
      const sub = obj(res.subscription || res.cloudAccount);
      return first(obj(item.vulnerableAsset).subscriptionName, sub.name);
    }
    case 'configurationFindings':
    case 'hostConfigurationRuleAssessments':
    case 'inventoryFindings':
    case 'softwareSupplyChainFindings': {
      const res = obj(item.resource);
      return str(obj(res.subscription || res.cloudAccount).name);
    }
    case 'vulnerabilityFindings':
      return str(obj(item.vulnerableAsset).subscriptionName);
    case 'dataFindingsV2':
      return str(obj(item.cloudAccount).name);
    case 'secretInstances': {
      const res = obj(item.resource);
      return first(obj(res.cloudAccount).name, res.name);
    }
    case 'excessiveAccessFindings': {
      const ca = obj(obj(item.principal).cloudAccount);
      return first(ca.name, ca.externalId);
    }
    case 'networkExposures':
      return str(obj(obj(item.exposedEntity).cloudAccount).name);
    default:
      return '';
  }
}

/** `getWiziItemPaths` (exclude_rules.js 87) = `exclude_matching.item_paths`: the file / secret paths a raw node carries (secret `path`, host-config `filePath`, malware `fileDetails.path`). */
export function itemPaths(node: WizNode | null | undefined): string[] {
  if (!node) return [];
  const item = obj(node);
  return [item.path, item.filePath, obj(item.fileDetails).path].filter((p): p is string => typeof p === 'string' && p !== '');
}

/** `itemNamespace` (pod-namespace.js), used UNCHANGED: the pod namespace of a configurationFindings / issues node, `null` for every other type (never invented). */
export function itemNamespace(node: WizNode, queryType: WizQueryTypeId): string | null {
  return legacyItemNamespace(node, queryType);
}

/** The title shape of the VPC firewall CSPM rules the bulk import folds into one finding per resource (wizi.js 3989). */
export const VPC_FIREWALL_TITLE_RE = /^VPC firewall rule[s]? should restrict .+ access/i;
/** True for a configurationFindings node of a VPC firewall rule (by its title, as legacy does). */
export function isVpcFirewallItem(node: WizNode, queryType: WizQueryTypeId): boolean {
  return queryType === 'configurationFindings' && VPC_FIREWALL_TITLE_RE.test(itemTitle(node, queryType));
}
