/**
 * Product field rules, mirroring `_validate_product_fields` in backend/routes/products.py (lines 133-193):
 * name <= 100, owner <= 100 (OPTIONAL: the form may leave it empty only if the API does; the DB column is NOT NULL
 * but the validator accepts "" ), ownerEmail REQUIRED, must contain "@", <= 254, env <= 100 (free text, not an enum),
 * subscriptionIds 1..50 items of <= 100 chars, scanFrequency in monthly | quarterly | annual.
 */
export const PRODUCT_LIMITS = {
  nameMax: 100,
  ownerMax: 100,
  ownerEmailMax: 254,
  envMax: 100,
  subscriptionsMin: 1,
  subscriptionsMax: 50,
  subscriptionIdMax: 100,
  /** Version notes (textarea maxlength in the legacy save dialog; the server truncates at 1000). */
  versionNotesMax: 500,
} as const;

/** Required by the backend on create (`REQUIRED_FIELDS`). Owner is required to be PRESENT in the payload, not non-empty. */
export const PRODUCT_REQUIRED_FIELDS = ['name', 'owner', 'ownerEmail', 'env', 'subscriptionIds'] as const;

/** DB CHECK `ck_products_scan_frequency`. The legacy UI offers exactly these three. */
export const SCAN_FREQUENCIES = ['monthly', 'quarterly', 'annual'] as const;
export type ScanFrequency = (typeof SCAN_FREQUENCIES)[number];
/** Months between published versions (`_FREQ_MONTHS` in backend/routes/pipeline.py). */
export const SCAN_FREQUENCY_MONTHS: Record<ScanFrequency, number> = { monthly: 1, quarterly: 3, annual: 12 };
/** Pipeline "due this month" window in days (`_pipeline_status`: next due within 30 days). */
export const PIPELINE_DUE_SOON_DAYS = 30;

/** Suggested (not enforced) environment names; the field is free text up to `envMax`. */
export const SUGGESTED_ENVS = ['prod', 'preprod', 'dev', 'test'] as const;

export type ProductFieldError = 'nameRequired' | 'nameTooLong' | 'ownerTooLong' | 'emailRequired' | 'emailInvalid' | 'emailTooLong' | 'envTooLong' | 'subscriptionsRequired' | 'subscriptionsTooMany' | 'subscriptionTooLong';

export interface ProductFieldValues {
  name: string;
  owner: string;
  ownerEmail: string;
  env: string;
  subscriptionIds: readonly string[];
}

/** The same checks as the backend validator, as stable error codes the form maps to messages. */
export function validateProductFields(v: ProductFieldValues): Partial<Record<keyof ProductFieldValues, ProductFieldError>> {
  const e: Partial<Record<keyof ProductFieldValues, ProductFieldError>> = {};
  const name = v.name.trim();
  if (!name) e.name = 'nameRequired';
  else if (v.name.length > PRODUCT_LIMITS.nameMax) e.name = 'nameTooLong';
  if (v.owner.length > PRODUCT_LIMITS.ownerMax) e.owner = 'ownerTooLong';
  const email = v.ownerEmail.trim();
  if (!email) e.ownerEmail = 'emailRequired';
  else if (!email.includes('@')) e.ownerEmail = 'emailInvalid';
  else if (email.length > PRODUCT_LIMITS.ownerEmailMax) e.ownerEmail = 'emailTooLong';
  if (v.env.length > PRODUCT_LIMITS.envMax) e.env = 'envTooLong';
  if (v.subscriptionIds.length < PRODUCT_LIMITS.subscriptionsMin) e.subscriptionIds = 'subscriptionsRequired';
  else if (v.subscriptionIds.length > PRODUCT_LIMITS.subscriptionsMax) e.subscriptionIds = 'subscriptionsTooMany';
  else if (v.subscriptionIds.some((s) => s.length > PRODUCT_LIMITS.subscriptionIdMax)) e.subscriptionIds = 'subscriptionTooLong';
  return e;
}
