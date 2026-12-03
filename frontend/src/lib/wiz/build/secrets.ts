import type { LegacyFinding } from '../../report/legacy';
import { mapWiziSeverity } from '../extract';
import type { WizNode } from '../types';
import { first, idText, newFinding, obj, pushLine, sevLabel, txt } from './common';

/** `importSecretFinding` (wizi.js 2939): a SECR node (an exposed secret). The `Path:` line is what consolidation / merge rewrite into `Affected Paths`. */
export function buildSecret(node: WizNode): LegacyFinding {
  const item = obj(node);
  const sev = mapWiziSeverity(item.severity);
  const res = obj(item.resource);
  const rule = obj(item.rule);

  const title = first(item.name, rule.name) || 'Secret Finding ' + idText(item);
  const description = 'זוהה סוד חשוף מסוג ' + (txt(item.type) || title || 'לא ידוע');
  const impact = 'חשיפת סוד ברמת ' + sevLabel(sev) + ' — עלול לאפשר גישה לא מורשית למשאבים';

  const technical: string[] = [];
  pushLine(technical, 'Cloud: ', res.cloudPlatform);
  pushLine(technical, 'Resource: ', res.name);
  pushLine(technical, 'Type: ', res.nativeType);
  pushLine(technical, 'Region: ', res.region);
  pushLine(technical, 'Secret Type: ', item.type);
  pushLine(technical, 'Path: ', item.path);

  return newFinding({
    category: 'SECR',
    title,
    severity: sev,
    description,
    impact,
    technical,
    recs: ['לבצע רוטציה מיידית של הסוד החשוף', 'להעביר סודות ל-Secrets Manager / Key Vault'],
    owner: first(res.name, res.cloudPlatform),
  });
}
