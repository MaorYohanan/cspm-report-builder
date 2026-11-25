// ═══════════════════════════════════════════
// Resource-list cap for imported findings (BL-38 follow-up)
// A finding consolidated from many resources keeps only the first RESOURCE_CAP names in its
// technical-details line, followed by "ועוד N...". The full list is kept on finding._resources so
// a later merge into the same finding does not lose or double-count the hidden resources.
// ═══════════════════════════════════════════

import { isReferenceLine, isWizPortalUrl } from './report-technical.js';
import { findUrls } from './linkify.js';
import { buildWizReference } from './wiz-reference.js';

export var RESOURCE_CAP = 5;

var LINE_PREFIXES = ['Entity:', 'Resource:', 'Principal:', 'Affected Resources:'];
// "ועוד 7..." (current) and "(+ 7 more — see Wiz report)" (legacy 10-cap) suffixes
var MORE_SUFFIX = /\s*(?:ועוד\s+\d+\.{0,3}|\(\+\s*\d+\s+more[^)]*\))\s*$/;

export function findResourceLineIndex(technical) {
  for (var i = 0; i < technical.length; i++) {
    for (var p = 0; p < LINE_PREFIXES.length; p++) {
      if (typeof technical[i] === 'string' && technical[i].startsWith(LINE_PREFIXES[p])) return i;
    }
  }
  return -1;
}

export function parseResourceValue(value) {
  var text = String(value || '').replace(MORE_SUFFIX, '');
  return text.split(',').map(function(s) { return s.trim(); }).filter(Boolean);
}

export function formatResourceValue(names) {
  if (names.length <= RESOURCE_CAP) return names.join(', ');
  return names.slice(0, RESOURCE_CAP).join(', ') + ' ועוד ' + (names.length - RESOURCE_CAP) + '...';
}

// Full resource list of a finding: the stored list if present, else parsed from the line.
export function getFullResources(finding) {
  if (Array.isArray(finding._resources) && finding._resources.length) return finding._resources.slice();
  var idx = findResourceLineIndex(finding.technical || []);
  if (idx < 0) return [];
  var line = finding.technical[idx];
  return parseResourceValue(line.slice(line.indexOf(':') + 1));
}

// "Reference: <wiz link>" is always the LAST technical-details line (any existing Reference line,
// whatever its case, is moved to the end).
export function moveReferenceToEnd(finding) {
  if (!finding || !Array.isArray(finding.technical)) return;
  var refs = finding.technical.filter(function(l) { return typeof l === 'string' && /^Reference:/i.test(l); });
  if (!refs.length) return;
  finding.technical = finding.technical.filter(function(l) { return !(typeof l === 'string' && /^Reference:/i.test(l)); })
    .concat(refs);
}

// Rewrite the resource line of `finding` from `names` (default: its current full list).
export function capResourceLine(finding, names) {
  if (!finding || !Array.isArray(finding.technical)) return;
  var all = names || getFullResources(finding);
  var idx = findResourceLineIndex(finding.technical);
  if (idx < 0) return;
  var prefix = finding.technical[idx].split(':')[0];
  if (all.length > RESOURCE_CAP) finding._resources = all.slice();
  else delete finding._resources;
  if (all.length) finding.technical[idx] = prefix + ': ' + formatResourceValue(all);
  moveReferenceToEnd(finding);
}

// A "Reference: <Wiz portal link>" line (the one this module adds). Other Reference lines (a template's advisory or
// blog link, a manual one) are not Wiz portal lines and are never touched here.
function isWizPortalReference(line) {
  if (typeof line !== 'string' || !isReferenceLine(line)) return false;
  var u = findUrls(line)[0];
  return !!u && isWizPortalUrl(u);
}

// When a Wiz reference URL was attached at import time (finding._wizRef), add a "Reference: <url>" technical line
// after the resource line, when the list was capped OR the import marked it as always-referenced
// (finding._wizRefAlways: the aggregated VULN finding, whose reader needs the CVE list at any resource count).
// It replaces only the PREVIOUS Wiz portal Reference line; every other Reference line is kept.
function applyReference(finding) {
  var url = finding._wizRef;
  var always = !!finding._wizRefAlways;
  delete finding._wizRef;
  delete finding._wizRefAlways;
  if (!url || !Array.isArray(finding.technical)) return;
  if (!always && (!finding._resources || finding._resources.length <= RESOURCE_CAP)) return;
  finding.technical = finding.technical.filter(function(l) { return !isWizPortalReference(l); });
  finding.technical.push('Reference: ' + url);
}

// Re-import into an existing aggregated SECR finding: extend the finding's own Wiz secret-findings Reference line with
// the resources / cloud accounts of the new items (the finding carries no other record of its resource ids: they live in
// that URL). Never invents: no such line -> nothing happens; an existing link without a resourceId filter (capped, or
// ids unknown) stays without one; a new item without an id also drops the filter instead of narrowing the link.
// Only that one line is replaced (in place); the line is kept last. Returns true when the line was rewritten.
export function mergeSecretReference(finding, newItems, extraAccountIds) {
  if (!finding || !Array.isArray(finding.technical)) return false;
  var at = -1;
  for (var i = 0; i < finding.technical.length; i++) {
    var l = finding.technical[i];
    if (isWizPortalReference(l) && /^https?:\/\/app\.wiz\.io\/findings\/secret-findings\?filters=/i.test(findUrls(l)[0])) at = i;
  }
  if (at < 0) return false;
  var filters;
  try {
    var q = findUrls(finding.technical[at])[0].split('filters=')[1].split('&')[0];
    filters = JSON.parse(decodeURIComponent(q.replace(/\+/g, ' ')));
  } catch (e) { return false; }
  var name = ((filters.name || {}).equals || [])[0];
  var accounts = [].concat(((filters.cloudAccount || {}).equals) || [], extraAccountIds || []);
  var ids = Array.isArray((filters.resourceId || {}).equals) && filters.resourceId.equals.length ? filters.resourceId.equals.slice() : null;
  if (!name || !accounts.length) return false;
  if (ids) {
    for (var k = 0; k < (newItems || []).length; k++) {
      var rid = String((((newItems[k] || {}).resource) || {}).id || '').trim();
      if (!rid) { ids = null; break; }
      if (ids.indexOf(rid) === -1) ids.push(rid);
    }
  }
  var items = ids ? ids.map(function(id) { return { name: name, resource: { id: id } }; }) : [{ name: name }];
  var url = buildWizReference('secretInstances', items, { subscriptionExternalIds: accounts });
  if (!url) return false;
  finding.technical[at] = 'Reference: ' + url;
  moveReferenceToEnd(finding);
  return true;
}

export function capResourceLines(findings) {
  (findings || []).forEach(function(f) { capResourceLine(f); applyReference(f); moveReferenceToEnd(f); });
}
