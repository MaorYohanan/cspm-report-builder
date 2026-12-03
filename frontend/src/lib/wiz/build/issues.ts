import { itemNamespace, withNamespaceLine } from '@legacy/pod-namespace.js';
import type { LegacyFinding } from '../../report/legacy';
import { mapWiziCategory, mapWiziSeverity } from '../extract';
import type { WizNode } from '../types';
import { arr, extractRecommendations, first, firstSentence, idText, newFinding, obj, projectNames, pushLine, sevLabel, txt } from './common';

/** `importIssueFinding` (wizi.js 2583): an Issue node; the category comes from the entity (`mapWiziCategory`). */
export function buildIssue(node: WizNode): LegacyFinding {
  const issue = obj(node);
  const rules = arr(issue.sourceRules);
  const rule = rules.length ? obj(rules[0]) : {};
  const entity = obj(issue.entitySnapshot);
  const sev = mapWiziSeverity(issue.severity);
  const cat = mapWiziCategory(entity);

  const title = first(rule.name, issue.description) || 'Wizi Issue ' + idText(issue);
  const description = first(issue.description, rule.name);
  const label = sevLabel(sev);
  let impact = 'חשיפת משאב לסיכון ברמת ' + label;
  if (txt(entity.name)) impact += ' — ' + txt(entity.name);

  let technical: string[] = [];
  pushLine(technical, 'Cloud: ', entity.cloudPlatform);
  pushLine(technical, 'Subscription: ', entity.subscriptionName);
  pushLine(technical, 'Region: ', entity.region);
  pushLine(technical, 'Entity: ', entity.name);
  pushLine(technical, 'Type: ', entity.nativeType);
  technical = withNamespaceLine(technical, [itemNamespace(node, 'issues')]); // only when a namespace is known
  const ruleLine = firstSentence(rule.description);
  if (ruleLine) technical.push('Rule: ' + ruleLine);

  const recs = extractRecommendations(rule, label);
  for (const n of arr(issue.notes).map((x) => txt(obj(x).text)).filter(Boolean)) technical.push('Note: ' + n);

  const projects = projectNames(issue);
  const owner = projects.length ? projects.join(', ') : txt(entity.subscriptionName);

  return newFinding({ category: cat, title, severity: sev, description, impact, technical, recs, owner });
}
