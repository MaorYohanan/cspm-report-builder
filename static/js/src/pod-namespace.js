// ═══════════════════════════════════════════
// Pod namespace of a raw Wiz node (CSPM pod findings) — pure functions, no DOM, testable in Node.
// Python twin: pod_namespace / item_namespace / namespace_tech_lines / with_namespace_line in
// backend/services/exclude_matching.py; tests/test_pod_namespace.py runs both on the same vectors.
//
// A Wiz pod finding has no namespace field: it is embedded in resource.providerId, e.g.
//   EKS  arn:aws:eks:<region>:<acct>:cluster/<cluster>/pod/<namespace>/<pod>
//   GKE  https://container.googleapis.com/.../pod/<namespace>/<pod>
// Verified live (3000 pod findings, EKS + GKE): the last two segments are <namespace>/<pod> and <pod> equals
// resource.name. Anything else yields null: a namespace is never invented.
// The character class is the DNS-1123 label alphabet (plus "." and "_"): it can never contain "," or whitespace,
// so a namespace cannot break the comma-separated "Namespace:" line.
// ═══════════════════════════════════════════

var POD_PROVIDER_RE = /\/pod\/([A-Za-z0-9._-]+)\/([^/]+)$/;
var NS_NAME_RE = /^[A-Za-z0-9._-]+$/;
export var NAMESPACE_LINE_PREFIX = 'Namespace:';

function str(v) { return typeof v === 'string' ? v : ''; }
function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }

/** Namespace of a POD resource ({type, nativeType, name, providerId}), else null. */
export function podNamespace(resource) {
  var r = obj(resource);
  if (str(r.type).toUpperCase() !== 'POD' && str(r.nativeType).toLowerCase() !== 'pod') return null;
  var name = str(r.name);
  var providerId = str(r.providerId);
  if (!name || !providerId) return null;
  var m = POD_PROVIDER_RE.exec(providerId);
  if (!m || m[2] !== name) return null;
  return m[1];
}

/**
 * The namespace of a raw Wiz node, or null.
 * configurationFindings: parsed from resource.providerId (pods only).
 * issues: entitySnapshot.kubernetesNamespaceName when set, else the same pod parse on the entity.
 * An entity that IS a namespace gets null (a title_resource rule already covers it).
 */
export function itemNamespace(item, qt) {
  item = obj(item);
  if (qt === 'configurationFindings') return podNamespace(item.resource);
  if (qt === 'issues') {
    var ent = obj(item.entitySnapshot);
    if (str(ent.type).toLowerCase() === 'namespace' || str(ent.nativeType).toLowerCase() === 'namespace') return null;
    var ns = str(ent.kubernetesNamespaceName);
    if (NS_NAME_RE.test(ns)) return ns;
    return podNamespace(ent);
  }
  return null;
}

/** De-duplicated (case-sensitive), order-preserving list of the non-empty namespace strings. */
export function uniqueNamespaces(namespaces) {
  var out = [];
  (namespaces || []).forEach(function(n) {
    if (typeof n === 'string' && n && out.indexOf(n) === -1) out.push(n);
  });
  return out;
}

/** Unique namespaces of a list of raw nodes, in node order. */
export function itemsNamespaces(items, qt) {
  return uniqueNamespaces((items || []).map(function(it) { return itemNamespace(it, qt); }));
}

/**
 * ["Namespace: a, b"] for the unique namespaces, [] when there is none.
 * Not capped on purpose (unlike the Resource line): the list is de-duplicated, so it is bounded by the number of
 * distinct namespaces, and a hidden namespace would defeat both the filter rule and the kubectl commands.
 */
export function namespaceTechLines(namespaces) {
  var ns = uniqueNamespaces(namespaces);
  return ns.length ? [NAMESPACE_LINE_PREFIX + ' ' + ns.join(', ')] : [];
}

/**
 * Copy of `technical` carrying the Namespace line for `namespaces` (no namespaces: unchanged copy).
 * An existing "Namespace:" line is replaced in place; otherwise the line goes right after the "Type:" line, else after
 * the Resource/Entity line, else before "Reference:" (which stays last), else at the end.
 */
export function withNamespaceLine(technical, namespaces) {
  var out = (technical || []).slice();
  var made = namespaceTechLines(namespaces);
  if (!made.length) return out;
  function first(pred) {
    for (var i = 0; i < out.length; i++) if (typeof out[i] === 'string' && pred(out[i])) return i;
    return -1;
  }
  var i = first(function(l) { return l.startsWith(NAMESPACE_LINE_PREFIX); });
  if (i >= 0) { out[i] = made[0]; return out; }
  i = first(function(l) { return l.startsWith('Type:'); });
  if (i < 0) i = first(function(l) { return l.startsWith('Resource:') || l.startsWith('Entity:'); });
  if (i >= 0) { out.splice(i + 1, 0, made[0]); return out; }
  i = first(function(l) { return l.toLowerCase().startsWith('reference:'); });
  out.splice(i < 0 ? out.length : i, 0, made[0]);
  return out;
}

/** Namespaces listed in the finding's "Namespace:" technical line ([] when there is none). */
export function findingNamespaces(finding) {
  var lines = (finding && Array.isArray(finding.technical)) ? finding.technical : [];
  for (var i = 0; i < lines.length; i++) {
    if (typeof lines[i] === 'string' && lines[i].startsWith(NAMESPACE_LINE_PREFIX)) {
      return uniqueNamespaces(lines[i].slice(NAMESPACE_LINE_PREFIX.length).split(',').map(function(s) { return s.trim(); }));
    }
  }
  return [];
}

/**
 * Bring a finding's Namespace line in line with the raw nodes behind it (new or merged into it).
 * merge=false: the finding was just built from `items` -> the line lists their namespaces.
 * merge=true : the finding already existed -> the line lists its current namespaces + the new nodes' ones.
 *   A pre-existing finding that has resources but NO Namespace line (imported before this feature) is left alone:
 *   its older resources' namespaces are unknown, and a partial list would read as complete.
 */
export function syncNamespaceLine(finding, items, qt, merge, hadResources) {
  if (!finding || !Array.isArray(finding.technical)) return;
  var current = merge ? findingNamespaces(finding) : [];
  if (merge && !current.length && hadResources) return;
  var all = uniqueNamespaces(current.concat(itemsNamespaces(items, qt)));
  if (!all.length) return;
  finding.technical = withNamespaceLine(finding.technical, all);
}
