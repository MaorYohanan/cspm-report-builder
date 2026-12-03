import type { LegacyFinding } from '../../report/legacy';
import type { WizNode } from '../types';
import { idText, newFinding, obj, pushLine, sevLabel, txt } from './common';

/** `importNetworkExposureFinding` (wizi.js 3036): a NEXP node; high when the source range includes 0.0.0.0, else medium. */
export function buildNetworkExposure(node: WizNode): LegacyFinding {
  const item = obj(node);
  const entity = obj(item.exposedEntity);
  const isPublic = txt(item.sourceIpRange).includes('0.0.0.0');
  const sev = isPublic ? 'high' : 'medium';

  const title = 'Network Exposure — ' + (txt(entity.name) || idText(item));
  let description = 'חשיפת רשת של ' + (txt(entity.name) || 'משאב') + ' מ-' + (txt(item.sourceIpRange) || 'unknown');
  if (txt(item.portRange)) description += ' בפורטים ' + txt(item.portRange);

  let impact = 'חשיפת רשת ברמת ' + sevLabel(sev);
  if (isPublic) impact += ' — המשאב נגיש מהאינטרנט (0.0.0.0/0)';

  const technical: string[] = [];
  pushLine(technical, 'Entity: ', entity.name);
  pushLine(technical, 'Type: ', entity.type);
  pushLine(technical, 'Source IP: ', item.sourceIpRange);
  pushLine(technical, 'Port Range: ', item.portRange);
  pushLine(technical, 'Exposure Type: ', item.type);

  const recs: string[] = [];
  if (isPublic) recs.push('להגביל גישה מ-0.0.0.0/0 לטווחי IP ספציפיים');
  recs.push('לוודא שרק פורטים נדרשים פתוחים');
  recs.push('להשתמש ב-Private Endpoint / VPN במידת האפשר');

  return newFinding({ category: 'NEXP', title, severity: sev, description, impact, technical, recs, owner: txt(entity.name) });
}
