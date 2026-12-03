import type { LegacyFinding } from '../../report/legacy';
import type { BuildContext } from '../buildApi';
import { itemListedResourceName, itemSubscriptionName } from '../extract';
import type { WizNode, WizQueryTypeId } from '../types';
import { attachWizRef, entityLineIndex, obj, reconcileProjectLine, subscriptionLineIndex, txt, uniqueTruthy, writeSecrPaths } from './common';
import { buildSingle } from './single';

/**
 * A rule-id group (one rule, one or more nodes) -> ONE new finding (wizi.js 1463-1601 query, 4301-4388 bulk; identical except that only the query path
 * writes the VULN packages / versions / instance count).
 * = the first node's finding + owner = every subscription name + the consolidation block when there are several nodes: the Wiz reference (SECR always),
 * the resource line of all nodes, `Affected Packages` / `Versions` and the instance count (VULN), the Subscription line, the SECR paths and instance count.
 * NOT done here (the pipeline does): `_ruleKey`, `_wizSourceId`, the Namespace line of a consolidated group, priority defaults, the resource cap.
 */
export function buildGroup(queryType: WizQueryTypeId, nodes: readonly WizNode[], ctx: BuildContext): LegacyFinding {
  const firstNode = nodes[0] as WizNode;
  const finding = buildSingle(queryType, firstNode, ctx);

  const allSubscriptions = uniqueTruthy(nodes.map((n) => itemSubscriptionName(n, queryType)));
  if (allSubscriptions.length > 0) finding.owner = allSubscriptions.join(', ');

  if (nodes.length <= 1) return finding;

  // Aggregated SECR: always referenced (the link lists every resource of the finding), like the aggregated VULN
  attachWizRef(finding, queryType, nodes, ctx, queryType === 'secretInstances' ? { always: true, subscriptionNames: allSubscriptions } : undefined);

  const allResources = uniqueTruthy(nodes.map((n) => itemListedResourceName(n, queryType)));

  // Vulnerabilities: all affected packages / versions and the instance count. QUERY PATH ONLY: the legacy bulk block (wizi.js 4328-4388) has no such step.
  if (queryType === 'vulnerabilityFindings' && ctx.path === 'query') {
    const allPackages: string[] = [];
    const allVersions: string[] = [];
    for (const n of nodes) {
      const item = obj(n);
      const asset = obj(item.vulnerableAsset);
      const pkg = txt(asset.package) || txt(asset.name);
      if (pkg && !allPackages.includes(pkg)) allPackages.push(pkg);
      const version = txt(item.version) || txt(asset.version);
      if (version && !allVersions.includes(version)) allVersions.push(version);
    }
    if (allPackages.length > 0) {
      const at = finding.technical.findIndex((l) => l.startsWith('Affected Package:') || l.startsWith('Package:'));
      const text = 'Affected Packages (' + allPackages.length + '): ' + allPackages.join(', ');
      if (at >= 0) finding.technical[at] = text;
      else finding.technical.splice(1, 0, text);
    }
    if (allVersions.length > 1) {
      const at = finding.technical.findIndex((l) => l.startsWith('Affected Version:'));
      const text = 'Affected Versions (' + allVersions.length + '): ' + allVersions.join(', ');
      if (at >= 0) finding.technical[at] = text;
      else finding.technical.splice(2, 0, text);
    }
    finding.impact += ' — ' + nodes.length + ' מופעים זוהו';
  }

  // Several resources: one Entity / Resource / Principal line (capped to 5 + "ועוד N..." by capResourceLines at the end of the import)
  if (allResources.length > 1) {
    const at = entityLineIndex(finding.technical);
    if (at >= 0) {
      const prefix = (finding.technical[at] ?? '').split(':')[0];
      finding.technical[at] = prefix + ': ' + allResources.join(', ');
      reconcileProjectLine(finding);
    } else {
      finding.technical.unshift('Affected Resources: ' + allResources.join(', '));
    }
  }

  // Several subscriptions: the Subscription / Account line lists them all
  if (allSubscriptions.length > 1) {
    const at = subscriptionLineIndex(finding.technical);
    if (at >= 0) {
      const prefix = (finding.technical[at] ?? '').split(':')[0];
      finding.technical[at] = prefix + ': ' + allSubscriptions.join(', ');
    }
  }

  // SECR: every unique path and the instance count
  if (queryType === 'secretInstances') {
    const allPaths: string[] = [];
    for (const n of nodes) {
      const p = txt(obj(n).path);
      if (p && !allPaths.includes(p)) allPaths.push(p);
    }
    writeSecrPaths(finding, allPaths);
    finding.description = finding.description.replace(/ — \d+ מופעים זוהו$/, '');
    finding.description += ' — ' + nodes.length + ' מופעים זוהו';
  }
  return finding;
}
