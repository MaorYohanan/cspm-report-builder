/**
 * The REAL audit vocabulary: the actions the backend writes (`record_event` call sites). The first 16 are the original set (legacy
 * labels in static/js/src/audit-log.js ACTION_LABELS, English in i18n.js: `LEGACY_AUDIT_ACTIONS`); BL-64 / BL-65 added the user
 * create / delete, the restore-kept-admin event and the organisation-template writes, whose labels live only in the i18n catalogues
 * (the legacy screen shows their raw key). Nothing else is ever logged: logins, exports, scans and 403s are NOT audited.
 *
 * API entry (`event_to_dict`, backend/services/audit_service.py): id, timestamp (UTC ISO "...Z"), actor (an e-mail,
 * "system", "app-token" or "anonymous"), action, entity_type, entity_id (nullable), product_id (nullable), details
 * (parsed JSON, plain text, or null), source_ip (nullable: null for system events), user_agent (nullable, inert text).
 * The API returns NO role and NO outcome (`actor_role` is stored but omitted). Filters are exact-match, one action at a
 * time, `date_from` / `date_to` (YYYY-MM-DD, inclusive) and server paging (page_size 1..100, default 25).
 */
export const LEGACY_AUDIT_ACTIONS = [
  'version.publish',
  'version.delete',
  'product.delete',
  'finding.delete',
  'exception.add',
  'exception.temporary',
  'exception.acknowledge',
  'exception.remove',
  'exception.temporary_consumed',
  'exclude_rule.create',
  'exclude_rule.update',
  'exclude_rule.toggle',
  'exclude_rule.delete',
  'user.role_change',
  'system.backup',
  'system.restore',
] as const;
export type LegacyAuditAction = (typeof LEGACY_AUDIT_ACTIONS)[number];

/** BL-64 / BL-65: user and organisation-template writes (`template.toggle` = only `active` changed; `user.restore_admin` = a restore re-added / promoted the restoring admin). */
export const AUDIT_ACTIONS = [
  ...LEGACY_AUDIT_ACTIONS,
  'user.create',
  'user.delete',
  'user.restore_admin',
  'template.create',
  'template.update',
  'template.toggle',
  'template.delete',
  'auth.login',
  'auth.login_failed',
  'auth.locked',
  'user.password_set',
  'user.password_change',
  // Session revocation 2026-12-13: an admin (or the user themselves) ended every session of an account (details.self = true for the self-service menu item).
  'user.sessions_revoked',
  // Security audit 2026-12-13: one aggregated row per refused sign-in flood, sign-out, a refused Google sign-in (details.reason: token_error | unverified_email | domain_not_allowed | not_on_allow_list), every proxied raw Wiz GraphQL query, every "ignore issue" sent to Wiz.
  'auth.login_flood',
  'auth.logout',
  'auth.oauth_denied',
  'wiz.graphql_proxy',
  'wiz.ignore_issue',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** Entity types written by those call sites (`version`, `product`, `finding`, `exclude_rule`, `user`, `system`, `template`). */
export const LEGACY_AUDIT_ENTITY_TYPES = ['version', 'product', 'finding', 'exclude_rule', 'user', 'system'] as const;
export type LegacyAuditEntityType = (typeof LEGACY_AUDIT_ENTITY_TYPES)[number];
export const AUDIT_ENTITY_TYPES = [...LEGACY_AUDIT_ENTITY_TYPES, 'template', 'wiz_query', 'wiz_finding'] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

/** Which entity type each action logs. `entity_id` is: version string, product id, finding TITLE, rule id, user id, template id, backup filename (restore, restore_admin: null). */
export const AUDIT_ENTITY_BY_ACTION: Readonly<Record<AuditAction, AuditEntityType>> = {
  'version.publish': 'version',
  'version.delete': 'version',
  'product.delete': 'product',
  'finding.delete': 'finding',
  'exception.add': 'finding',
  'exception.temporary': 'finding',
  'exception.acknowledge': 'finding',
  'exception.remove': 'finding',
  'exception.temporary_consumed': 'finding',
  'exclude_rule.create': 'exclude_rule',
  'exclude_rule.update': 'exclude_rule',
  'exclude_rule.toggle': 'exclude_rule',
  'exclude_rule.delete': 'exclude_rule',
  'user.role_change': 'user',
  'system.backup': 'system',
  'system.restore': 'system',
  'user.create': 'user',
  'user.delete': 'user',
  'user.restore_admin': 'user',
  'template.create': 'template',
  'template.update': 'template',
  'template.toggle': 'template',
  'template.delete': 'template',
  'auth.login': 'user',
  'auth.login_failed': 'user',
  'auth.locked': 'user',
  'user.password_set': 'user',
  'user.password_change': 'user',
  'user.sessions_revoked': 'user',
  'auth.login_flood': 'user',
  'auth.logout': 'user',
  'auth.oauth_denied': 'user',
  'wiz.graphql_proxy': 'wiz_query',
  'wiz.ignore_issue': 'wiz_finding',
};

/** Hebrew label (legacy audit-log.js) and English label (legacy i18n.js) of every LEGACY action; the newer actions are labelled in the catalogues only. */
export const AUDIT_ACTION_LABELS: Readonly<Record<LegacyAuditAction, { he: string; en: string }>> = {
  'version.publish': { he: 'פרסום גרסה', en: 'Version published' },
  'version.delete': { he: 'מחיקת גרסה', en: 'Version deleted' },
  'product.delete': { he: 'מחיקת מוצר', en: 'Product deleted' },
  'finding.delete': { he: 'מחיקת ממצא', en: 'Finding deleted' },
  'exception.add': { he: 'הוספת חריגה', en: 'Exception added' },
  'exception.temporary': { he: 'חריגה זמנית', en: 'Temporary exception' },
  'exception.acknowledge': { he: 'אישור חריגה', en: 'Exception acknowledged' },
  'exception.remove': { he: 'הסרת חריגה', en: 'Exception removed' },
  'exception.temporary_consumed': { he: 'חריגה זמנית נצרכה/הוסרה אוטומטית', en: 'Temporary exception auto-consumed / dropped' },
  'exclude_rule.create': { he: 'יצירת כלל החרגה', en: 'Exclude rule created' },
  'exclude_rule.update': { he: 'עדכון כלל החרגה', en: 'Exclude rule updated' },
  'exclude_rule.toggle': { he: 'הפעלה/השבתה של כלל החרגה', en: 'Exclude rule toggled' },
  'exclude_rule.delete': { he: 'מחיקת כלל החרגה', en: 'Exclude rule deleted' },
  'user.role_change': { he: 'שינוי תפקיד משתמש', en: 'User role changed' },
  'system.backup': { he: 'גיבוי מערכת', en: 'System backup' },
  'system.restore': { he: 'שחזור מערכת', en: 'System restore' },
};

export const ENTITY_TYPE_LABELS: Readonly<Record<LegacyAuditEntityType, { he: string; en: string }>> = {
  version: { he: 'גרסה', en: 'Version' },
  product: { he: 'מוצר', en: 'Product' },
  finding: { he: 'ממצא', en: 'Finding' },
  exclude_rule: { he: 'כלל החרגה', en: 'Exclude rule' },
  user: { he: 'משתמש', en: 'User' },
  system: { he: 'מערכת', en: 'System' },
};

/** An action key the log may contain even though this list does not know it: render the raw key (legacy behaviour). */
export const isKnownAuditAction = (key: string): key is AuditAction => (AUDIT_ACTIONS as readonly string[]).includes(key);

/** `details` is parsed JSON, plain text (when the stored text is not JSON) or null. */
export type AuditDetails = Record<string, unknown> | unknown[] | string | number | boolean | null;

/** Server paging limits of `GET /admin/audit-log` (audit_service.py `MAX_PAGE_SIZE` / `DEFAULT_PAGE_SIZE`). */
export const AUDIT_PAGE = { default: 25, max: 100 } as const;

/** Actors that are not people (resolve_actor): scans/startup write `system`, the shared bearer token `app-token`. */
export const SYSTEM_ACTORS = ['system', 'app-token', 'anonymous'] as const;
