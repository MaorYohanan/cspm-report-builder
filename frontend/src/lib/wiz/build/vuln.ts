import type { LegacyFinding } from '../../report/legacy';
import type { BuildContext } from '../buildApi';
import { mapWiziSeverity } from '../extract';
import type { WizNode } from '../types';
import { attachWizRef, first, idText, newFinding, obj, projectNames, pushLine, pushUnique, sevLabel, txt } from './common';

/** `importVulnFinding` (wizi.js 2738): ONE vulnerability node (a CVE on an asset). */
export function buildVuln(node: WizNode): LegacyFinding {
  const item = obj(node);
  const sev = mapWiziSeverity(item.severity);

  const title = first(item.name, item.detailedName) || 'Vuln Finding ' + idText(item);
  const description = first(item.CVEDescription, item.description) || title;

  const label = sevLabel(sev);
  const hasScore = item.score != null;
  let impact = 'פגיעות ברמת ' + label;
  if (hasScore) impact += ' (CVSS: ' + String(item.score) + ')';
  if (item.hasExploit) impact += ' — קיים Exploit ידוע';

  const technical: string[] = [];
  if (hasScore) technical.push('CVSS Score: ' + String(item.score));
  pushLine(technical, 'Affected Version: ', item.version);
  if (item.hasExploit) technical.push('Exploit Available: כן');
  if (item.hasFix) technical.push('Fix Available: כן');
  pushLine(technical, 'Fixed Version: ', item.fixedVersion);
  const projects = projectNames(item);
  if (projects.length) technical.push('Projects: ' + projects.join(', '));
  if (txt(item.firstDetectedAt)) technical.push('First Detected: ' + txt(item.firstDetectedAt).split('T')[0]);

  const recs: string[] = [];
  if (txt(item.remediation)) recs.push(txt(item.remediation));
  if (txt(item.fixedVersion)) recs.push('עדכון לגרסה: ' + txt(item.fixedVersion));
  if (!recs.length) recs.push('לטפל בפגיעות בהתאם לרמת החומרה (' + label + ')');

  return newFinding({ category: 'VULN', title, severity: sev, description, impact, technical, recs, owner: projects.length ? projects.join(', ') : '' });
}

/**
 * MORE than 5 vulnerabilities become ONE finding (wizi.js 1159-1210 query, 3915-3985 bulk; the two builds are identical): counts of critical / high,
 * the affected resources and subscriptions; the Wiz link is always attached (`_wizRefAlways`: the reader needs the CVE list).
 */
export function aggregateVuln(nodes: readonly WizNode[], ctx: BuildContext): LegacyFinding {
  let highestSev = 'high';
  let critCount = 0;
  let highCount = 0;
  const resourceNames: string[] = [];
  const subscriptionNames: string[] = [];
  for (const n of nodes) {
    const item = obj(n);
    const sev = mapWiziSeverity(item.severity);
    if (sev === 'critical') {
      critCount += 1;
      highestSev = 'critical';
    } else if (sev === 'high') highCount += 1;
    const asset = obj(item.vulnerableAsset);
    pushUnique(resourceNames, txt(asset.name));
    pushUnique(subscriptionNames, txt(asset.subscriptionName));
  }
  const technical: string[] = ['Total Vulnerabilities: ' + nodes.length];
  if (critCount) technical.push('Critical: ' + critCount);
  if (highCount) technical.push('High: ' + highCount);
  if (resourceNames.length) technical.push('Affected Resources: ' + resourceNames.join(', '));
  if (subscriptionNames.length) technical.push('Subscriptions: ' + subscriptionNames.join(', '));

  const finding = newFinding({
    category: 'VULN',
    title: 'Multiple vulnerabilities with high and above severity',
    severity: highestSev,
    description: 'נמצאו ' + nodes.length + ' פגיעויות ברמת חומרה גבוהה ומעלה',
    impact: 'פגיעויות מרובות ברמת חומרה גבוהה ומעלה — ' + critCount + ' קריטיות, ' + highCount + ' גבוהות',
    technical,
    recs: ['לטפל בפגיעויות בהתאם לרמת החומרה ולעדכן את הרכיבים הפגיעים'],
    owner: subscriptionNames.join(', '),
  });
  attachWizRef(finding, 'vulnerabilityFindings', nodes, ctx, { always: true, subscriptionNames });
  return finding;
}
