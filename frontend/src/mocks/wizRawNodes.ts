import type { WizNode } from '../lib/wiz/types';
import type { WizRow } from './ext-import-export';

/**
 * MOCK ONLY (Phase 6, package S1). Turns a fixture result row (`WizRow`) into a SYNTHETIC RAW Wiz node of its query type, so mock mode feeds the very same
 * pipeline as live mode (`lib/wiz`: extractors, `classify`, `rowView`, `runImport`). The node shapes follow `lib/wiz/nodes.ts` (the field lists of
 * backend/graphql/queries.py): only fields the real nodes have, so a screen that works on these nodes works on a real response.
 *
 * Round trip: title, resource, subscription, category, severity, status / result, path, namespace, principal, remediation and rule id of the row come back out of
 * the extractors (EOL / supply-chain / network titles gain the legacy " — resource" suffix, which is what the extractor does to a real node). Synthetic data only.
 */

const WIZ_SEVERITY: Record<WizRow['severity'], string> = { critical: 'CRITICAL', high: 'HIGH', medium: 'MEDIUM', low: 'LOW', info: 'INFORMATIONAL' };

/** `entitySnapshot.type` whose `mapWiziCategory` is the category (the order of its tests is what matters, see lib/wiz/extract.ts). */
const ENTITY_TYPE_BY_CATEGORY: Record<string, string> = {
  CSPM: 'BUCKET',
  KSPM: 'KUBERNETES_CLUSTER',
  DSPM: 'DATABASE',
  NEXP: 'NETWORK_SECURITY_GROUP',
  EAPM: 'IAM_ROLE',
  HSPM: 'VIRTUAL_MACHINE',
  SECR: 'SECRET',
  EOLM: 'VIRTUAL_MACHINE',
  VULN: 'VIRTUAL_MACHINE',
};

/** A synthetic remediation text: real rules carry one, so a built finding gets real recommendations (and the AI enrichment has something to summarise). */
const REMEDIATION = 'Review the configuration of the affected resource and restrict access to the intended principals only.';

const detail = (row: WizRow, key: string): string => row.details.find((d) => d.key === key)?.value ?? '';
const POD_PROVIDER = (ns: string, name: string): string => `https://container.googleapis.com/v1/projects/example-project/locations/region-1/clusters/example-cluster/pod/${ns}/${name}`;

/** A raw node for one fixture row. Deterministic: the node id is the row's UUID. */
export function rowToNode(row: WizRow): WizNode {
  const severity = WIZ_SEVERITY[row.severity];
  const status = row.status;
  const created = `${row.createdAt}T08:00:00Z`;
  const region = detail(row, 'region');
  const cloud = detail(row, 'cloud');
  const account = { name: row.subscription, cloudProvider: cloud || 'GCP', externalId: `ext-${row.subscription}` };
  const base = { id: row.uuid, severity, status };
  const isPod = row.namespace !== undefined;
  const resource = (extra: WizNode = {}): WizNode => ({
    name: row.resource,
    nativeType: isPod ? 'Pod' : 'resource',
    ...(isPod ? { type: 'POD', providerId: POD_PROVIDER(row.namespace as string, row.resource) } : {}),
    ...(region ? { region } : {}),
    ...extra,
  });
  const rule = (extra: WizNode = {}): WizNode => ({ id: row.ruleId, name: row.title, shortId: row.shortId, remediationInstructions: REMEDIATION, ...extra });

  switch (row.typeId) {
    case 'issues':
      return {
        ...base,
        sourceRules: [{ id: row.ruleId, name: row.title, remediationInstructions: REMEDIATION }],
        description: row.title,
        createdAt: created,
        entitySnapshot: {
          name: row.resource,
          type: isPod ? 'POD' : (ENTITY_TYPE_BY_CATEGORY[row.category] ?? 'BUCKET'),
          nativeType: isPod ? 'Pod' : 'resource',
          subscriptionName: row.subscription,
          cloudPlatform: cloud || 'GCP',
          ...(region ? { region } : {}),
          ...(isPod ? { kubernetesNamespaceName: row.namespace } : {}),
        },
      };
    case 'configurationFindings':
      return { ...base, name: row.title, result: row.result ?? 'FAIL', analyzedAt: created, rule: rule(), resource: resource({ subscription: account }) };
    case 'hostConfigurationRuleAssessments':
      return { ...base, result: row.result ?? 'FAIL', rule: rule(), resource: resource({ subscription: account, cloudPlatform: cloud || 'GCP' }) };
    case 'inventoryFindings':
      return { ...base, rule: rule(), resource: resource({ cloudAccount: account, cloudPlatform: cloud || 'GCP' }) };
    case 'vulnerabilityFindings': {
      const [pkg = '', version = ''] = detail(row, 'package').split(' ');
      const score = Number(detail(row, 'cvss'));
      return {
        ...base,
        name: row.title,
        ...(Number.isFinite(score) && score > 0 ? { score } : {}),
        hasExploit: detail(row, 'exploit') === 'yes',
        hasFix: detail(row, 'fix') === 'yes',
        fixedVersion: detail(row, 'fixedVersion') || null,
        version,
        detailedName: pkg,
        firstDetectedAt: created,
        vulnerableAsset: { name: row.resource, type: 'VIRTUAL_MACHINE', subscriptionName: row.subscription },
      };
    }
    case 'endOfLifeFindings': {
      const [pkg = row.title, version = ''] = detail(row, 'package').split(' ');
      return { ...base, detailedName: pkg || row.title, version, firstDetectedAt: created, vulnerableAsset: { name: row.resource, type: 'VIRTUAL_MACHINE', subscriptionName: row.subscription } };
    }
    case 'dataFindingsV2':
      return { ...base, name: row.title, dataClassifier: { name: detail(row, 'classifier') || 'Classifier', category: 'PII' }, graphEntity: { name: row.resource, type: 'BUCKET' }, cloudAccount: account };
    case 'secretInstances':
      return { ...base, name: row.title, type: 'PRIVATE_KEY', ...(row.path ? { path: row.path } : {}), rule: { name: row.title }, resource: { name: row.resource, nativeType: 'repositoryFile', cloudAccount: account } };
    case 'excessiveAccessFindings':
      return {
        id: row.uuid,
        severity,
        status,
        name: row.title,
        cloudPlatform: cloud || 'GCP',
        ...(row.remediation ? { remediationType: row.remediation } : {}),
        principal: { graphEntity: { name: row.principal ?? row.resource, type: 'SERVICE_ACCOUNT' }, cloudAccount: account },
      };
    case 'networkExposures':
      // No severity or status on a real exposure; a 0.0.0.0 source range is what the builder calls "high".
      return { id: row.uuid, sourceIpRange: row.severity === 'critical' || row.severity === 'high' ? '0.0.0.0/0' : '192.0.2.0/24', portRange: detail(row, 'portRange') || '22', type: 'PUBLIC_IP', exposedEntity: { name: row.resource, type: 'VIRTUAL_MACHINE', cloudAccount: account } };
    case 'softwareSupplyChainFindings': {
      const [pkg = row.title, version = ''] = detail(row, 'package').split(' ');
      return { ...base, name: row.title, packageName: pkg, packageVersion: version, resource: { name: row.resource, type: 'REPOSITORY', subscription: account } };
    }
    case 'malwareFindings':
      return { ...base, name: row.title, classification: { familyName: 'ExampleFamily', type: 'TROJAN' }, ...(row.path ? { fileDetails: { path: row.path } } : {}), createdAt: created, resource: { name: row.resource, type: 'VIRTUAL_MACHINE', nativeType: 'virtualMachine', cloudAccount: account } };
  }
}
