// ═══════════════════════════════════════════
// Wiz portal "Reference" link for consolidated findings (BL-38 follow-up)
// Builds a filtered Wiz portal view for a finding whose resource list was capped, so the
// reader can see the rest. URL shapes are copied from the Reference links already used in
// real reports (vulnerability / EOL: JSON `filters=` query; configuration / host
// configuration: Rison fragment). Returns null when no reliable link can be built.
// ═══════════════════════════════════════════

var BASE = 'https://app.wiz.io';

function jsonFilters(obj) {
  return encodeURIComponent(JSON.stringify(obj));
}

// Wiz's fragment format: strings are ~'value with NO closing quote; the whole fragment is
// percent-encoded (~ ( ) ' included), exactly like links copied from the portal.
function encodeFragment(raw) {
  return encodeURIComponent(raw).replace(/[~()']/g, function(c) {
    return '%' + c.charCodeAt(0).toString(16).toUpperCase();
  });
}

function risonId(id) {
  return String(id).replace(/[^A-Za-z0-9._-]/g, '');
}

function subscriptionIds(items) {
  var ids = [];
  (items || []).forEach(function(it) {
    var id = (((it || {}).resource || {}).subscription || {}).id;
    if (id && ids.indexOf(id) === -1) ids.push(id);
  });
  return ids;
}

function firstRuleId(items, qt) {
  for (var i = 0; i < (items || []).length; i++) {
    var it = items[i] || {};
    var id = qt === 'issues' ? ((it.sourceRules || [])[0] || {}).id : (it.rule || {}).id;
    if (id) return id;
  }
  return null;
}

// Subscription external ids for the cloudAccount filter: ctx.subscriptionExternalIds (array) and/or
// ctx.subscriptionExternalId (single), de-duplicated.
function externalIds(ctx) {
  var raw = [].concat(ctx.subscriptionExternalIds || [], ctx.subscriptionExternalId || []);
  var out = [];
  raw.forEach(function(id) {
    id = String(id || '').trim();
    if (id && out.indexOf(id) === -1) out.push(id);
  });
  return out;
}

// Cloud accounts carried by the imported items themselves (the data the finding is built from), as [{ id, name }]
// de-duplicated by id in item order: the asset's subscriptionExternalId (vulnerability / end-of-life nodes) or the
// resource's cloudAccount.externalId (secret instances, inventory-based end-of-life). Never invented: an item without
// an external id contributes nothing.
export function itemAccounts(qt, items) {
  var out = [];
  (items || []).forEach(function(it) {
    it = it || {};
    var id = '', name = '';
    if (qt === 'vulnerabilityFindings' || qt === 'endOfLifeFindings') {
      var asset = it.vulnerableAsset || {};
      id = asset.subscriptionExternalId; name = asset.subscriptionName;
    }
    if (!id && (qt === 'secretInstances' || qt === 'endOfLifeFindings')) {
      var ca = (it.resource || {}).cloudAccount || {};
      id = ca.externalId; name = ca.name;
    }
    id = String(id || '').trim();
    if (!id) return;
    for (var i = 0; i < out.length; i++) if (out[i].id === id) return;
    out.push({ id: id, name: String(name || '').trim() });
  });
  return out;
}

// Secret instances: the Wiz name of the rule (same value the importer groups and titles by: item.name || rule.name)
function secretName(items) {
  for (var i = 0; i < (items || []).length; i++) {
    var it = items[i] || {};
    var n = String(it.name || (it.rule || {}).name || '').trim();
    if (n) return n;
  }
  return '';
}

// Distinct resource ids of the secret instances, or null when the filter must be left out: no items, an item
// without a resource id (a partial list would hide resources), or more than SECRET_ID_CAP ids (URL length).
var SECRET_ID_CAP = 40;
function secretResourceIds(items) {
  if (!items || !items.length) return null;
  var ids = [];
  for (var i = 0; i < items.length; i++) {
    var id = String((((items[i] || {}).resource) || {}).id || '').trim();
    if (!id) return null;
    if (ids.indexOf(id) === -1) ids.push(id);
  }
  return ids.length <= SECRET_ID_CAP ? ids : null;
}

export function buildWizReference(qt, items, ctx) {
  ctx = ctx || {};
  var accts = externalIds(ctx);
  if (!accts.length && (qt === 'vulnerabilityFindings' || qt === 'endOfLifeFindings' || qt === 'secretInstances')) {
    accts = itemAccounts(qt, items).map(function(a) { return a.id; });     // the imported items' own account ids
  }
  var acct = accts.length ? accts : null;

  if (qt === 'vulnerabilityFindings') {
    if (!acct) return null;
    return BASE + '/findings/vulnerability-findings?filters=' + jsonFilters({
      severity: { equals: ['HIGH', 'CRITICAL'] },
      hasFix: { equals: true },
      hasExploit: { equals: true },
      cloudAccount: { equals: acct },
      validatedInRuntime: { equals: true }
    }) + '&groupBy=' + encodeURIComponent('["VULNERABLE_ASSET"]');
  }
  if (qt === 'endOfLifeFindings') {
    if (!acct) return null;
    return BASE + '/findings/end-of-life-findings?filters=' + jsonFilters({
      cloudAccount: { equals: acct }
    }) + '&groupBy=' + encodeURIComponent('["VULNERABLE_ASSET"]');
  }
  if (qt === 'configurationFindings') {
    var cid = firstRuleId(items, qt);
    if (!cid) return null;
    // Same shape as a working portal link: rule + cloud account (Wiz account id) + empty groupBy
    var accts = subscriptionIds(items).map(function(a) { return "~'" + risonId(a); }).join('');
    return BASE + '/findings/configuration-findings/cloud#' + encodeFragment(
      "~(filters~(status~(equals~(~'OPEN))~rule~(equals~(~'" + risonId(cid) + '))' +
      (accts ? '~cloudAccount~(equals~(' + accts + '))' : '') + ')~groupBy~(~))');
  }
  if (qt === 'hostConfigurationRuleAssessments') {
    var hid = firstRuleId(items, qt);
    if (!hid) return null;
    var haccts = subscriptionIds(items).map(function(a) { return "~'" + risonId(a); }).join('');
    return BASE + '/findings/host-configuration#' + encodeFragment(
      "~(filters~(status~(equals~(~'OPEN))~hostConfigurationRule~(equals~(~'" + risonId(hid) + '))' +
      (haccts ? '~cloudAccount~(equals~(' + haccts + '))' : '') + '))');
  }
  if (qt === 'secretInstances') {
    // Aggregated SECR finding: the Wiz secret-findings view filtered to this finding's name, cloud account(s) and
    // resources. Shape copied from a real portal link (key order included; '+' for spaces like the issues link).
    // No account or no real Wiz name (a 'Secret Finding <id>' title is only our fallback) -> no link.
    if (!acct) return null;
    var sname = secretName(items);
    if (!sname) return null;
    var filters = { severity: { notEquals: ['INFORMATIONAL'] }, status: { equals: ['OPEN'] } };
    var rids = secretResourceIds(items);
    if (rids) filters.resourceId = { equals: rids };      // left out when unknown for any item or over the cap: the URL stays short
    filters.cloudAccount = { equals: acct };
    filters.name = { equals: [sname] };                   // the full finding title in its original case, as in working portal links
    return BASE + '/findings/secret-findings?filters=' + jsonFilters(filters).replace(/%20/g, '+');
  }
  if (qt === 'issues') {
    var title = ctx.title ? String(ctx.title).trim() : '';
    if (!title) return null;
    // Portal links write spaces in the search text as '+' (not %20 / %2B)
    return BASE + '/issues?filters=' + jsonFilters({
      status: { equals: ['OPEN', 'IN_PROGRESS'] },
      search: { contains: title }
    }).replace(/%20/g, '+');
  }
  return null;
}
