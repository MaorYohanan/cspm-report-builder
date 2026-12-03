import type { DocMeta } from '../../../lib/report/doc';
import type { WizItem, WizNode, WizQueryTypeId, WizResolvedSubscription } from '../../../lib/wiz/types';

/**
 * AUTO-FILL of the report details from what a fetch returned (legacy `extractWiziAutoFillData`, the banner after the first query fetch and after a bulk run; wizi.js 2158-2275).
 * Pure: the page decides when to offer it (only while the report client is empty) and writes the patch through the store's `setMeta`. NEVER overwrites: `autoFillPatch`
 * only contains fields that are empty at the moment the user accepts.
 */

type Obj = { [field: string]: unknown };
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The key-topic lines of the report (Hebrew: they are report text, copied from the legacy page). */
const TOPIC_BY_TYPE: Readonly<Partial<Record<WizQueryTypeId, string>>> = {
  configurationFindings: 'תצורת ענן (CSPM)',
  hostConfigurationRuleAssessments: 'תצורת שרתים (Host Configuration)',
  vulnerabilityFindings: 'פגיעויות (Vulnerabilities)',
  dataFindingsV2: 'אבטחת מידע (DSPM)',
  secretInstances: 'סודות חשופים (Secrets)',
  excessiveAccessFindings: 'הרשאות יתר (Excessive Access)',
  networkExposures: 'חשיפה לאינטרנט (Network Exposure)',
  inventoryFindings: 'משאבים בסוף חיים (EOL)',
  endOfLifeFindings: 'רכיבים בסוף חיים (End of Life)',
  softwareSupplyChainFindings: 'שרשרת אספקה (Software Supply Chain)',
};

export interface AutoFillFacts {
  /** Subscription external ids (or names when a node has no id), in first-seen order. */
  subscriptions: string[];
  clouds: string[];
  topics: string[];
}

const add = (list: string[], value: string): void => {
  if (value && !list.includes(value)) list.push(value);
};

function readNode(node: WizNode, qt: WizQueryTypeId, out: AutoFillFacts): void {
  const addSubscription = (externalId: unknown, name: unknown): void => add(out.subscriptions, str(externalId) || str(name));
  switch (qt) {
    case 'issues': {
      const es = obj(node.entitySnapshot);
      addSubscription(es.subscriptionExternalId, es.subscriptionName);
      add(out.clouds, str(es.cloudPlatform));
      break;
    }
    case 'configurationFindings':
    case 'hostConfigurationRuleAssessments':
    case 'inventoryFindings': {
      const res = obj(node.resource);
      const sub = obj(res.subscription ?? res.cloudAccount);
      addSubscription(sub.externalId, sub.name);
      add(out.clouds, str(sub.cloudProvider) || str(res.cloudPlatform));
      break;
    }
    case 'endOfLifeFindings':
    case 'softwareSupplyChainFindings': {
      const res = obj(node.resource);
      const ca = obj(res.cloudAccount);
      addSubscription(ca.externalId, ca.name);
      add(out.clouds, str(ca.cloudProvider) || str(res.cloudPlatform));
      break;
    }
    case 'vulnerabilityFindings': {
      const asset = obj(node.vulnerableAsset);
      add(out.subscriptions, str(asset.subscriptionName));
      const type = str(asset.type);
      if (type) add(out.topics, `פגיעויות ב-${type.replace(/_/g, ' ')}`);
      break;
    }
    case 'dataFindingsV2': {
      const ca = obj(node.cloudAccount);
      add(out.subscriptions, str(ca.name));
      add(out.clouds, str(ca.cloudProvider));
      break;
    }
    case 'secretInstances': {
      const res = obj(node.resource);
      add(out.subscriptions, str(obj(res.cloudAccount).name));
      add(out.clouds, str(res.cloudPlatform));
      break;
    }
    case 'excessiveAccessFindings': {
      add(out.clouds, str(node.cloudPlatform));
      const ca = obj(obj(node.principal).cloudAccount);
      addSubscription(ca.externalId, ca.name);
      break;
    }
    case 'networkExposures': {
      add(out.subscriptions, str(obj(obj(node.exposedEntity).cloudAccount).name));
      break;
    }
    default:
      break; // issues-like types without a branch in the legacy function (malware): nothing to read
  }
}

/** What the fetched nodes say about the report: subscriptions, cloud providers and the key topics of the types present (a type with no node adds no topic). */
export function extractAutoFill(items: readonly WizItem[]): AutoFillFacts {
  const out: AutoFillFacts = { subscriptions: [], clouds: [], topics: [] };
  const types = new Set<WizQueryTypeId>();
  for (const item of items) {
    types.add(item.queryType);
    readNode(item.node, item.queryType, out);
  }
  for (const qt of types) add(out.topics, TOPIC_BY_TYPE[qt] ?? '');
  return out;
}

/** What the banner offers: the strings that would be written into EMPTY fields. */
export interface AutoFillData {
  client: string;
  cloud: string;
  keyTopics: string;
}

/**
 * The offer after a fetch. Query: the typed subscription text is the client (legacy: "it is the cloud provider ID the user searched for"), else the subscriptions found in
 * the nodes. Bulk: the external ids the server resolved, else their names. `null` when there is neither a client nor a cloud to offer.
 */
export function buildAutoFill(opts: { path: 'query' | 'bulk'; items: readonly WizItem[]; subscriptionText: string; resolved: WizResolvedSubscription | null }): AutoFillData | null {
  const facts = extractAutoFill(opts.items);
  const client =
    opts.path === 'bulk'
      ? (opts.resolved?.externalIds ?? []).join(', ') || (opts.resolved?.names ?? []).join(', ')
      : opts.subscriptionText.trim() || facts.subscriptions.join(', ');
  const cloud = facts.clouds.join(', ');
  if (!client && !cloud) return null;
  return { client, cloud, keyTopics: facts.topics.join('\n') };
}

/** Is the offer still worth making? Only while the report client is empty (the legacy condition). */
export const shouldOfferAutoFill = (meta: Pick<DocMeta, 'client'>): boolean => meta.client.trim() === '';

/** The `setMeta` patch of accepting the offer: ONLY fields that are empty right now (the report date is filled with today when empty). Empty object = nothing to write. */
export function autoFillPatch(meta: Pick<DocMeta, 'client' | 'cloud' | 'keyTopics' | 'reportDate'>, data: AutoFillData, today: string): Partial<Pick<DocMeta, 'client' | 'cloud' | 'keyTopics' | 'reportDate'>> {
  const patch: Partial<Pick<DocMeta, 'client' | 'cloud' | 'keyTopics' | 'reportDate'>> = {};
  if (data.client && meta.client.trim() === '') patch.client = data.client;
  if (data.cloud && meta.cloud.trim() === '') patch.cloud = data.cloud;
  if (data.keyTopics && meta.keyTopics.trim() === '') patch.keyTopics = data.keyTopics;
  if (meta.reportDate.trim() === '' && Object.keys(patch).length > 0) patch.reportDate = today;
  return patch;
}
