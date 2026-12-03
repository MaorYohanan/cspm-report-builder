import type { LegacyFinding } from '../../report/legacy';
import { mapWiziSeverity } from '../extract';
import type { WizNode } from '../types';
import { extractRecommendations, firstSentence, idText, newFinding, obj, pushLine, sevLabel, txt } from './common';

/** `importHostConfigFinding` (wizi.js 2788): a host configuration rule assessment (HSPM). */
export function buildHostConfig(node: WizNode): LegacyFinding {
  const item = obj(node);
  const sev = mapWiziSeverity(item.severity);
  const rule = obj(item.rule);
  const res = obj(item.resource);
  const sub = obj(res.subscription);

  const title = txt(rule.name) || 'Host Config Finding ' + idText(item);
  const description = txt(rule.name);
  const label = sevLabel(sev);
  let impact = 'חשיפת Host לסיכון ברמת ' + label;
  if (txt(res.name)) impact += ' — ' + txt(res.name);

  const technical: string[] = [];
  pushLine(technical, 'Cloud: ', res.cloudPlatform);
  pushLine(technical, 'Subscription: ', sub.name);
  pushLine(technical, 'Region: ', res.region);
  pushLine(technical, 'Resource: ', res.name);
  pushLine(technical, 'Type: ', res.nativeType);
  pushLine(technical, 'Result: ', item.result);
  pushLine(technical, 'File Path: ', item.filePath);
  const detail = firstSentence(rule.description);
  if (detail) technical.push('Rule Detail: ' + detail);

  return newFinding({ category: 'HSPM', title, severity: sev, description, impact, technical, recs: extractRecommendations(rule, label), owner: txt(sub.name) });
}
