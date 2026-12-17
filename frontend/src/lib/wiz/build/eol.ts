import type { LegacyFinding } from '../../report/legacy';
import type { BuildContext, EolAggregate } from '../buildApi';
import { itemSubscriptionName, mapWiziSeverity } from '../extract';
import { EOL_ROWS_KEY, eolBodyLines, eolRowsOf } from '../eolRows';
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
 * BL-74 / EOL appendix: `softwareSupplyChainFindings` nodes join it too, and the finding carries `_eolRows` (one row per component and version with every
 * resource, see eolRows.ts). The finding body lists the first rows and points at the appendix of the PDF, which prints them all.
 * The two paths differ in small ways and are ported exactly: the query path reads the account from `asset.subscriptionName || resource.cloudAccount.name`;
 * the bulk path reads `getNodeSubscriptionName`. (A component without a name has no row; the legacy bulk path printed a `- .` line for it.)
 */
export function aggregateEol(items: readonly WizItem[], ctx: BuildContext): EolAggregate {
  const bulk = ctx.path !== 'query';
  let highestSev = 'medium';
  const subscriptions: string[] = [];

  for (const { queryType, node } of items) {
    const item = obj(node);
    const sev = mapWiziSeverity(item.severity);
    if (sev === 'critical') highestSev = 'critical';
    else if (sev === 'high' && highestSev !== 'critical') highestSev = 'high';

    pushUnique(
      subscriptions,
      bulk || queryType === 'softwareSupplyChainFindings'
        ? itemSubscriptionName(node, queryType)
        : first(obj(item.vulnerableAsset).subscriptionName, obj(obj(item.resource).cloudAccount).name),
    );
  }

  const rows = eolRowsOf(items);
  const technical = eolBodyLines(rows);
  if (subscriptions.length) technical.push('Subscription: ' + subscriptions.join(', '));
  // The Wiz link is the end-of-life view of the account(s): built from the EOL / inventory nodes only (supply-chain packages have no such view).
  // It is a secondary pointer (the appendix is the complete list), so it may show more than the filter rules leave in the report.
  const eolNodes = items.filter((i) => i.queryType !== 'softwareSupplyChainFindings').map((i) => i.node);
  const refLine = eolNodes.length > 0 ? eolReferenceLine(subscriptions, eolNodes, ctx) : null;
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
    { exception: { active: false, reason: '' }, notes: [], ...(rows.length ? { [EOL_ROWS_KEY]: rows } : {}) },
  );
  return { finding, rows, subscriptions };
}
