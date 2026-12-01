/**
 * Typed fictional fixtures for every screen mock (Phase 2). Import from '../../mocks' only; never inline data in a screen.
 * "Today" is frozen at NOW (2026-11-30) so screenshots and tests are deterministic. Hebrew UI text, English Wiz titles.
 * Counts and risk are always DERIVED (selectors.ts), never hard-coded in a screen.
 */
export * from './types';
export * from './l10n';
export * from './selectors';
export { FINDINGS, FINDING_BY_ID } from './findings';
export { REPORT, REPORT_SUMMARY } from './report';
export {
  PRODUCTS,
  PRODUCT_BY_ID,
  PRODUCT_VERSIONS,
  VERSION_DIFFS,
  PIPELINE,
  WIZ_SUBSCRIPTIONS,
  CURRENT_PRODUCT_ID,
  CURRENT_RISK,
  versionsOf,
  diffFor,
} from './products';
export { SCAN_RESULTS, SCAN_BY_ID, scansOf } from './scans';
export { EXCEPTIONS, FILTER_RULES, MEMORY_ENTRIES, PRODUCTS_WITHOUT_PUBLISHED } from './governance';
export { USERS, ROLE_INFO, ORG_TEMPLATES, AUDIT_EVENTS, AUDIT_FIXTURE_ACTIONS, type RoleInfo } from './admin';
export { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, AUDIT_ACTION_LABELS, ENTITY_TYPE_LABELS, AUDIT_ENTITY_BY_ACTION, type AuditAction, type AuditEntityType, type AuditDetails } from '../lib/auditVocabulary';
export { LIBRARY_FILES } from './library';
export { WIZ_QUERY_TYPES, WIZ_QUERY_TYPE_BY_ID, WIZ_PRESETS, wizTypesFor, type WizPreset } from './wiz';
export { NOTIFICATIONS, ACTIVITY, SHORTCUTS, PALETTE_ENTRIES } from './shell';
