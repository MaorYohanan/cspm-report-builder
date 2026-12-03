import type { LegacyFinding } from '../../report/legacy';
import { mapWiziSeverity } from '../extract';
import type { WizNode } from '../types';
import { first, newFinding, obj, pushLine, sevLabel, txt } from './common';

/** `importSscFinding` (wizi.js 3186): a software supply chain finding (category EOLM, like legacy). */
export function buildSsc(node: WizNode): LegacyFinding {
  const item = obj(node);
  const sev = mapWiziSeverity(item.severity);
  const res = obj(item.resource);
  const ca = obj(res.cloudAccount);
  const label = sevLabel(sev);

  const pkgName = first(item.packageName, item.name) || 'Software Package';
  const pkgVersion = txt(item.packageVersion);
  const resName = txt(res.name);

  const title = pkgName + (pkgVersion ? ' ' + pkgVersion : '') + (resName ? ' — ' + resName : '');
  let description = 'ממצא אבטחה בשרשרת האספקה: ' + pkgName;
  if (pkgVersion) description += ' גרסה ' + pkgVersion;
  if (resName) description += ' ב-' + resName;
  let impact = 'רכיב תוכנה ברמת ' + label;
  if (resName) impact += ' — ' + resName;

  const technical: string[] = [];
  pushLine(technical, 'Cloud: ', res.cloudPlatform);
  pushLine(technical, 'Account: ', ca.name);
  pushLine(technical, 'Region: ', res.region);
  pushLine(technical, 'Resource: ', res.name);
  pushLine(technical, 'Type: ', res.nativeType);
  if (pkgName) technical.push('Package: ' + pkgName);
  pushLine(technical, 'Version: ', pkgVersion);

  return newFinding(
    {
      category: 'EOLM',
      title,
      severity: sev,
      description,
      impact,
      technical,
      recs: ['לעדכן את ' + pkgName + ' לגרסה נתמכת ומאובטחת', 'לבחון את תלויות שרשרת האספקה ולצמצם חשיפה', 'לבדוק אם קיימים ניצולים ידועים (CVEs) עבור גרסה זו'],
      owner: txt(ca.name),
    },
    { exception: { active: false, reason: '' }, notes: [] },
  );
}
