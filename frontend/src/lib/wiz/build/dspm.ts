import type { LegacyFinding } from '../../report/legacy';
import { mapWiziSeverity } from '../extract';
import type { WizNode } from '../types';
import { first, idText, newFinding, obj, pushLine, sevLabel, txt } from './common';

/** `importDataFinding` (wizi.js 2895): a DSPM data finding (sensitive data in a store). */
export function buildData(node: WizNode): LegacyFinding {
  const item = obj(node);
  const sev = mapWiziSeverity(item.severity);
  const classifier = obj(item.dataClassifier);
  const entity = obj(item.graphEntity);
  const account = obj(item.cloudAccount);

  const title = first(item.name, classifier.name) || 'Data Finding ' + idText(item);
  let description = 'זוהה מידע רגיש מסוג ' + (first(classifier.name, item.name) || 'לא ידוע');
  if (txt(entity.name)) description += ' במשאב ' + txt(entity.name);

  let impact = 'חשיפת נתונים רגישים ברמת ' + sevLabel(sev);
  if (txt(classifier.category)) impact += ' (קטגוריה: ' + txt(classifier.category) + ')';

  const technical: string[] = [];
  pushLine(technical, 'Cloud: ', account.cloudProvider);
  pushLine(technical, 'Account: ', account.name);
  pushLine(technical, 'Entity: ', entity.name);
  pushLine(technical, 'Type: ', entity.type);
  pushLine(technical, 'Category: ', classifier.category);

  return newFinding({
    category: 'DSPM',
    title,
    severity: sev,
    description,
    impact,
    technical,
    recs: ['לבצע סיווג נתונים ולהגדיר בקרות גישה מתאימות', 'לוודא הצפנת נתונים רגישים'],
    owner: txt(account.name),
  });
}
