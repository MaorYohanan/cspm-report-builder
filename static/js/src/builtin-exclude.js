// ═══════════════════════════════════════════
// Built-in import filter (not a DB exclude rule): UNUSED Google default service accounts.
// A raw excessiveAccessFindings node is dropped when its remediation is DELETE_PRINCIPAL ("the account is
// unused, delete it") AND the principal is one of Google's own default service accounts
// (isGoogleDefaultSa in template-fill.js). Excessive-access findings of default SAs (DETACH_POLICY /
// REPLACE_POLICY) and unused CUSTOM service accounts are kept.
// Pure functions (no DOM) so they can be tested in Node. The Python twin is
// is_unused_google_default_sa_node() in backend/services/exclude_matching.py, used by the server-side
// pipeline scan; tests/test_builtin_exclude.py runs both on the same vectors.
// ═══════════════════════════════════════════
import { isGoogleDefaultSa, splitServiceAccountName } from './template-fill.js';

/** The principal name of a raw excessiveAccessFindings node (bare email or "projects/<p>/serviceAccounts/<email>"). */
export function eapmPrincipalName(item) {
  var p = (item && item.principal) || {};
  var ge = p.graphEntity || {};
  return typeof ge.name === 'string' ? ge.name : '';
}

/** True for a raw node of an unused Google default service account (remediation DELETE_PRINCIPAL). */
export function isUnusedGoogleDefaultSaNode(item, qt) {
  if (qt !== 'excessiveAccessFindings' || !item) return false;
  if (String(item.remediationType || '').trim().toUpperCase() !== 'DELETE_PRINCIPAL') return false;
  var sa = splitServiceAccountName(eapmPrincipalName(item));
  return !!sa && isGoogleDefaultSa(sa.email);
}

/** Every built-in import filter in one call; wizi.js uses it in both import paths. */
export function isBuiltInExcluded(item, qt) {
  return isUnusedGoogleDefaultSaNode(item, qt);
}
