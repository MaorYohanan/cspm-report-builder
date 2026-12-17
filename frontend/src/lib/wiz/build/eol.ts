import type { LegacyFinding } from '../../report/legacy';
import type { BuildContext, EolAggregate } from '../buildApi';
import { itemSubscriptionName, mapWiziSeverity } from '../extract';
import { capEolLines, EOL_FULL_LINES_KEY, EOL_LINES_CAP } from '../eolLines';
import type { WizItem, WizNode } from '../types';
import { eolReferenceLine, first, firstSentence, idText, newFinding, obj, pushLine, pushUnique, sevLabel, txt } from './common';

/** The one title of the combined End of Life finding (wizi.js 1250 / 3865). The merge finds an existing one by it (lower-cased). */
export const EOL_AGGREGATE_TITLE = 'רכיבים בסוף חיים (End of Life)';

/** `importInventoryFinding` (wizi.js 3082): an inventory finding (category EOLM). */
export function buildInventory(node: WizNode): LegacyFinding {
  const item = obj(node);
  const sev = mapWiziSeverity(item.severity);
  const rule = obj(item.rule);
  const res = obj(item.resource);
  const ca = obj(res.cloudAccount);

  const title = txt(rule.name) || 'Inventory Finding ' + idText(item);
  const description = first(item.name, rule.name);
  let impact = 'משאב בסוף חיים (EOL) ברמת ' + sevLabel(sev);
  if (txt(res.name)) impact += ' — ' + txt(res.name);

  const technical: string[] = [];
  pushLine(technical, 'Cloud: ', res.cloudPlatform);
  pushLine(technical, 'Account: ', ca.name);
  pushLine(technical, 'Region: ', res.region);
  pushLine(technical, 'Resource: ', res.name);
  pushLine(technical, 'Type: ', res.nativeType);
  const detail = firstSentence(rule.description);
  if (detail) technical.push('Rule Detail: ' + detail);

  return newFinding({
    category: 'EOLM',
    title,
    severity: sev,
    description,
    impact,
    technical,
    recs: ['לעדכן או להחליף את המשאב לגרסה נתמכת', 'לתכנן מיגרציה בהתאם ללוח הזמנים של הספק'],
    owner: txt(ca.name),
  });
}

/** `importEndOfLifeFinding` (wizi.js 3129): ONE end-of-life node (a component on an asset). */
export function buildEndOfLife(node: WizNode): LegacyFinding {
  const item = obj(node);
  const sev = mapWiziSeverity(item.severity);
  const tech = obj(item.technology);
  const asset = obj(item.vulnerableAsset);
  const res = obj(item.resource);
  const ca = obj(res.cloudAccount);
  const label = sevLabel(sev);

  // Both the old endOfLifeFindings schema (tech.name) and the vulnerability-based one (detailedName)
  let techLabel = first(item.detailedName, tech.name) || 'End of Life Asset';
  if (!txt(item.detailedName) && txt(tech.version)) techLabel += ' ' + txt(tech.version);
  const resourceName = first(asset.name, res.name);
  const subscriptionName = first(asset.subscriptionName, ca.name);
  const eolDate = txt(tech.endOfLifeDate);
  const vendorStatus = txt(tech.vendorSupportStatus);

  const title = techLabel + (resourceName ? ' — ' + resourceName : '');
  let description = techLabel + ' הגיע לסוף תמיכה (EOL)';
  if (eolDate) description += ' בתאריך ' + eolDate;
  if (vendorStatus) description += '. סטטוס תמיכת ספק: ' + vendorStatus;
  let impact = 'רכיב בסוף חיים ברמת ' + label;
  if (resourceName) impact += ' — ' + resourceName;
  if (eolDate) impact += ' (EOL: ' + eolDate + ')';

  const technical: string[] = [];
  const cloud = first(subscriptionName, res.cloudPlatform);
  if (cloud) technical.push('Subscription: ' + cloud);
  if (resourceName) technical.push('Resource: ' + resourceName);
  pushLine(technical, 'Type: ', first(asset.type, res.nativeType));
  pushLine(technical, 'Version: ', first(item.version, tech.version));
  if (eolDate) technical.push('EOL Date: ' + eolDate);
  if (vendorStatus) technical.push('Vendor Support Status: ' + vendorStatus);
  if (item.hasFix) technical.push('Fix Available: Yes' + (txt(item.fixedVersion) ? ' (' + txt(item.fixedVersion) + ')' : ''));

  return newFinding(
    {
      category: 'EOLM',
      title,
      severity: sev,
      description,
      impact,
      technical,
      recs: ['לשדרג את ' + techLabel + ' לגרסה נתמכת בהקדם', 'לתכנן מיגרציה בהתאם ללוח הזמנים של הספק', 'לבחון חשיפות אבטחה הנובעות מחוסר עדכוני אבטחה ב-EOL'],
      owner: subscriptionName,
    },
    { exception: { active: false, reason: '' } },
  );
}

/**
 * All EOL nodes (query: only `endOfLifeFindings`; bulk: plus `inventoryFindings`) become ONE finding (wizi.js 1214-1277 query, 3813-3906 bulk).
 * BL-74: `softwareSupplyChainFindings` nodes join it too, and the component list is cut at `EOL_LINES_CAP` lines (see eolLines.ts).
 * The two paths differ in small ways and are ported exactly: the query path skips a component whose name is empty and reads the account from
 * `asset.subscriptionName || resource.cloudAccount.name`; the bulk path keeps a `- .` line for an empty name, reads `getNodeSubscriptionName`, and writes
 * an inventory node as `- <rule name> (<resource>).`.
 */
export function aggregateEol(items: readonly WizItem[], ctx: BuildContext): EolAggregate {
  const bulk = ctx.path !== 'query';
  let highestSev = 'medium';
  const techLines: string[] = [];
  const subscriptions: string[] = [];

  for (const { queryType, node } of items) {
    const item = obj(node);
    const sev = mapWiziSeverity(item.severity);
    if (sev === 'critical') highestSev = 'critical';
    else if (sev === 'high' && highestSev !== 'critical') highestSev = 'high';

    let techLine: string;
    let techName: string;
    if (queryType === 'inventoryFindings') {
      const rule = obj(item.rule);
      const res = obj(item.resource);
      techName = first(rule.name, item.name);
      techLine = '- ' + techName + (txt(res.name) ? ' (' + txt(res.name) + ')' : '') + '.';
    } else if (queryType === 'softwareSupplyChainFindings') {
      // BL-74: a supply-chain package joins the same finding: "- <package> <version>." (one line per package version)
      techName = first(item.packageName, item.name) + (txt(item.packageVersion) ? ' ' + txt(item.packageVersion) : '');
      techLine = '- ' + techName + '.';
    } else {
      const tech = obj(item.technology);
      techName = first(item.detailedName, tech.name, item.name);
      if (!txt(item.detailedName) && txt(tech.version)) techName += ' ' + txt(tech.version);
      const eolDate = txt(tech.endOfLifeDate);
      techLine = '- ' + techName + (eolDate ? ', EOL date ' + eolDate : '') + '.';
    }
    if (bulk ? techLine : techName) pushUnique(techLines, techLine);

    pushUnique(
      subscriptions,
      bulk || queryType === 'softwareSupplyChainFindings'
        ? itemSubscriptionName(node, queryType)
        : first(obj(item.vulnerableAsset).subscriptionName, obj(obj(item.resource).cloudAccount).name),
    );
  }

  // The Wiz link is the end-of-life view of the account(s): built from the EOL / inventory nodes only (supply-chain packages have no such view)
  const eolNodes = items.filter((i) => i.queryType !== 'softwareSupplyChainFindings').map((i) => i.node);
  const refLine = eolNodes.length > 0 ? eolReferenceLine(subscriptions, eolNodes, ctx) : null;
  const technical = capEolLines(techLines, refLine !== null);
  if (subscriptions.length) technical.push('Subscription: ' + subscriptions.join(', '));
  if (refLine) technical.push(refLine);

  const finding = newFinding(
    {
      category: 'EOLM',
      title: EOL_AGGREGATE_TITLE,
      severity: highestSev,
      description: 'זוהו ' + items.length + ' רכיבים שהגיעו לסוף תמיכה (EOL)',
      impact: 'רכיבים בסוף חיים — ' + items.length + ' ממצאים',
      technical,
      recs: ['לשדרג את הרכיבים שהגיעו לסוף תמיכה לגרסאות נתמכות', 'לתכנן מיגרציה בהתאם ללוחות הזמנים של הספקים', 'לבחון חשיפות אבטחה הנובעות מחוסר עדכוני אבטחה ב-EOL'],
      owner: subscriptions.join(', '),
    },
    { exception: { active: false, reason: '' }, notes: [], ...(techLines.length > EOL_LINES_CAP ? { [EOL_FULL_LINES_KEY]: techLines.slice() } : {}) },
  );
  return { finding, techLines, subscriptions };
}
