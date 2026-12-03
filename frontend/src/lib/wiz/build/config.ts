import { itemNamespace, withNamespaceLine } from '@legacy/pod-namespace.js';
import type { LegacyFinding } from '../../report/legacy';
import type { BuildContext } from '../buildApi';
import { itemTitle, mapWiziSeverity } from '../extract';
import type { WizNode } from '../types';
import { extractRecommendations, first, firstSentence, idText, newFinding, obj, pushLine, pushUnique, sevLabel, txt } from './common';

/** The framework names a `securitySubCategories` entry can map to, most recognised first (wizi.js 2681). Only the first 4 present are kept. */
const FRAMEWORK_PRIORITY = [
  'ISO 27001', 'NIST CSF', 'CIS Controls', 'PCI-DSS', 'SOC 2', 'NIST 800-53', 'NIST CSF 2.0', 'DORA', 'NIS2', 'CSA CCM',
  'AWS Security Best Practices', 'CIS AWS Benchmark', 'C5', 'IT Security Standards',
];
const FRAMEWORK_PATTERNS: ReadonlyArray<{ re: RegExp; name: string }> = [
  { re: /^(?:Organizational|Technological|People) controls/i, name: 'ISO 27001' },
  { re: /^\d+ (?:Inventory and Control|Secure Configuration|Account Management|Access Control Management|Malware Defenses|Network Infrastructure|Network Monitoring|Penetration Testing|Reduce Attack|Prevent Compromise|Restrict Internet)/i, name: 'CIS Controls' },
  { re: /^Data and Infrastructure Security|^Access control of cloud service|^Technical vulnerability management|^Security in development/i, name: 'CSA CCM' },
  { re: /^\d+(?:\.\d+)? Application Software Security/i, name: 'CIS Controls' },
  { re: /^(?:SI|AC|AU|CA|CM|CP|IA|IR|MA|MP|PE|PL|PM|PS|RA|SA|SC|SE) /i, name: 'NIST 800-53' },
  { re: /^Art \d+.*CHAPTER/i, name: 'DORA' },
  { re: /^Article \d+.*Cybersecurity/i, name: 'NIS2' },
  { re: /^\d+\.\d+ Product Safety and Security/i, name: 'C5' },
  { re: /^Protection of data and network functions/i, name: 'C5' },
  { re: /^(?:ID|PR|DE|RS|RC|GV)\.[A-Z]{2}/i, name: 'NIST CSF' },
  { re: /^PROTECT -|^IDENTIFY -|^DETECT -|^RESPOND -|^RECOVER -|^GOVERN -/i, name: 'NIST CSF 2.0' },
  { re: /^Elastic Compute Cloud|^Amazon |^AWS /i, name: 'AWS Security Best Practices' },
  { re: /^A\d+ /i, name: 'CIS AWS Benchmark' },
  { re: /^\d+\.\d+ (?:System components|Malicious software|Restrict physical|Maintain a policy|Build and maintain|Protect stored|Encrypt transmission|Track and monitor|Regularly test)/i, name: 'PCI-DSS' },
  { re: /^CC\d+/i, name: 'SOC 2' },
  { re: /^Patch Management|^Software & Application Management/i, name: 'IT Security Standards' },
];

/** Policies of a CSPM node: the first matching framework of every sub-category, deduplicated, in priority order, at most 4. */
function policiesOf(item: Record<string, unknown>): string[] {
  const set = new Set<string>();
  const subs = Array.isArray(item.securitySubCategories) ? item.securitySubCategories : [];
  for (const sc0 of subs) {
    const sc = obj(sc0);
    const catName = txt(obj(sc.category).name).trim();
    const scTitle = txt(sc.title);
    const fullText = catName ? catName + ' ' + scTitle : scTitle;
    for (const fp of FRAMEWORK_PATTERNS) {
      if (fp.re.test(fullText) || fp.re.test(catName)) {
        set.add(fp.name);
        break;
      }
    }
  }
  return FRAMEWORK_PRIORITY.filter((f) => set.has(f)).slice(0, 4);
}

/** `importConfigFinding` (wizi.js 2645): a CSPM node (cloud configuration rule). */
export function buildConfig(node: WizNode): LegacyFinding {
  const item = obj(node);
  const rule = obj(item.rule);
  const resource = obj(item.resource);
  const sub = obj(resource.subscription);
  const sev = mapWiziSeverity(item.severity);

  const title = first(rule.name, item.name) || 'Config Finding ' + idText(item);
  const description = first(item.name, rule.name);
  const label = sevLabel(sev);
  let impact = 'חשיפת משאב לסיכון ברמת ' + label;
  if (txt(resource.name)) impact += ' — ' + txt(resource.name);

  let technical: string[] = [];
  pushLine(technical, 'Cloud: ', sub.cloudProvider);
  pushLine(technical, 'Subscription: ', sub.name);
  pushLine(technical, 'Region: ', resource.region);
  pushLine(technical, 'Resource: ', resource.name);
  pushLine(technical, 'Type: ', first(resource.nativeType, resource.type));
  technical = withNamespaceLine(technical, [itemNamespace(node, 'configurationFindings')]); // pod namespace, only when known, right after Type
  pushLine(technical, 'Result: ', item.result);
  const detail = firstSentence(rule.description);
  if (detail) technical.push('Rule Detail: ' + detail);

  return newFinding({ category: 'CSPM', title, severity: sev, description, impact, technical, policies: policiesOf(item), recs: extractRecommendations(rule, label), owner: txt(sub.name) });
}

/**
 * The BULK-only aggregate of 2+ VPC firewall rules on ONE resource (wizi.js 4001-4067): "VPC firewall rules should restrict MULTIPLE accesses".
 * Severity: critical when any rule is, else high. The rule names are listed, the recommendations come from the first rule.
 */
export function aggregateVpcFirewall(nodes: readonly WizNode[], _ctx: BuildContext): LegacyFinding {
  void _ctx;
  const firstItem = obj(nodes[0]);
  const resource = obj(firstItem.resource);
  const sub = obj(resource.subscription);
  let highestSev = 'high';
  const ruleNames: string[] = [];
  for (const n of nodes) {
    if (mapWiziSeverity(obj(n).severity) === 'critical') highestSev = 'critical';
    pushUnique(ruleNames, itemTitle(n, 'configurationFindings'));
  }
  const label = sevLabel(highestSev);
  const resName = txt(resource.name);
  const technical: string[] = [];
  pushLine(technical, 'Cloud: ', sub.cloudProvider);
  pushLine(technical, 'Subscription: ', sub.name);
  pushLine(technical, 'Region: ', resource.region);
  pushLine(technical, 'Resource: ', resource.name);
  pushLine(technical, 'Type: ', first(resource.nativeType, resource.type));
  technical.push('Total Rules: ' + nodes.length);
  for (const r of ruleNames) technical.push('• ' + r);
  return newFinding({
    category: 'CSPM',
    title: 'VPC firewall rules should restrict MULTIPLE accesses',
    severity: highestSev,
    description: 'נמצאו ' + nodes.length + ' כללי VPC firewall על משאב ' + resName,
    impact: 'חשיפת משאב לסיכון ברמת ' + label + ' — ' + resName,
    technical,
    policies: [],
    recs: extractRecommendations(obj(firstItem.rule), label),
    owner: txt(sub.name),
  });
}
