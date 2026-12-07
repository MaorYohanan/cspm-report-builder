import type { LegacyFinding } from '../../report/legacy';
import { mapWiziSeverity } from '../extract';
import type { WizNode } from '../types';
import { eapmRoleFromDescription, extractRecommendations, first, idText, newFinding, obj, principalTechLines, pushLine, sevLabel, txt } from './common';

/** `importExcessiveAccessFinding` (wizi.js 2981): an EAPM node (excessive permissions). A GCP service account is written as `Principal:` + `Project:`. */
export function buildExcessiveAccess(node: WizNode): LegacyFinding {
  const item = obj(node);
  const sev = mapWiziSeverity(item.severity);
  const principal = obj(item.principal);
  const ge = obj(principal.graphEntity);
  const ca = obj(principal.cloudAccount);

  const title = txt(item.name) || 'Excessive Access ' + idText(item);
  const description = first(item.description) || title;
  const label = sevLabel(sev);
  let impact = 'הרשאות יתר ברמת ' + label;
  if (txt(ge.name)) impact += ' — ' + txt(ge.name);
  if (txt(ge.type)) impact += ' (' + txt(ge.type) + ')';

  const technical: string[] = [];
  pushLine(technical, 'Cloud: ', item.cloudPlatform);
  pushLine(technical, 'Account: ', ca.name);
  for (const l of principalTechLines(ge.name)) technical.push(l);
  pushLine(technical, 'Principal Type: ', ge.type);
  const role = eapmRoleFromDescription(item.description, ge.name);
  if (role) technical.push(role.label + ': ' + role.value);
  pushLine(technical, 'Remediation Type: ', item.remediationType);
  const involved = Array.isArray(item.involvedPolicies) ? item.involvedPolicies : [];
  if (involved.length) {
    technical.push('Involved Policies:');
    for (const p of involved) {
      const po = obj(p);
      technical.push('  • ' + (txt(po.name) || (typeof p === 'string' ? p : String(p))) + (txt(po.type) ? ' (' + txt(po.type) + ')' : ''));
    }
  }

  // remediationInstructions is on the node itself (not on a rule)
  const recs = extractRecommendations({ remediationInstructions: txt(item.remediationInstructions), description: txt(item.description) }, label);

  return newFinding({ category: 'EAPM', title, severity: sev, description, impact, technical, recs, owner: txt(ca.name) });
}
