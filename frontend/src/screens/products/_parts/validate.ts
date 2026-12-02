import type { ApiError } from '../../../api/errors';
import type { MessageKey } from '../../../i18n';
import { PRODUCT_LIMITS, validateProductFields, type ProductFieldError } from '../../../lib/productRules';
import type { ProductInput } from './store';

export type ProductErrors = Partial<Record<'name' | 'owner' | 'ownerEmail' | 'env' | 'subscriptionIds', MessageKey>>;

// Same rules as the backend `_validate_product_fields` (src/lib/productRules.ts): e-mail REQUIRED and must contain "@", owner
// OPTIONAL, at least one and at most 50 subscription ids of <= 100 characters, name <= 100, environment free text <= 100.
export const NAME_MAX = PRODUCT_LIMITS.nameMax;
export const SUB_MAX = PRODUCT_LIMITS.subscriptionIdMax;
export const ENV_MAX = PRODUCT_LIMITS.envMax;
export const SUBS_MAX = PRODUCT_LIMITS.subscriptionsMax;

const MESSAGE: Record<ProductFieldError, MessageKey> = {
  nameRequired: 'scr.products-registry.form.err.nameRequired',
  nameTooLong: 'scr.products-registry.form.err.nameLong',
  ownerTooLong: 'scr.products-registry.form.err.ownerLong',
  emailRequired: 'scr.products-registry.form.err.emailRequired',
  emailInvalid: 'scr.products-registry.form.err.emailInvalid',
  emailTooLong: 'scr.products-registry.form.err.emailLong',
  envTooLong: 'scr.products-registry.form.err.envLong',
  subscriptionsRequired: 'scr.products-registry.form.err.subsRequired',
  subscriptionsTooMany: 'scr.products-registry.form.err.subsTooMany',
  subscriptionTooLong: 'scr.products-registry.form.err.subLong',
};

/** Name must also be unique among the other products (case-insensitive). */
export function validateProduct(values: ProductInput, otherNames: readonly string[]): ProductErrors {
  const errors: ProductErrors = {};
  for (const [field, code] of Object.entries(validateProductFields(values))) errors[field as keyof ProductErrors] = MESSAGE[code];
  const name = values.name.trim();
  if (!errors.name && otherNames.some((n) => n.toLowerCase() === name.toLowerCase())) errors.name = 'scr.products-registry.form.err.nameTaken';
  return errors;
}

/** Validation of one subscription id typed into the multi-input (the server checks length and path traversal only). */
export function validateSubscriptionId(raw: string, existing: readonly string[]): MessageKey | null {
  const id = raw.trim();
  if (!id) return 'scr.products-registry.form.err.subEmpty';
  if (id.length > SUB_MAX) return 'scr.products-registry.form.err.subLong';
  if (id.includes('../') || id.includes('..\\') || id.includes('\0')) return 'scr.products-registry.form.err.subTraversal';
  if (existing.includes(id)) return 'scr.products-registry.form.err.subDuplicate';
  if (existing.length >= SUBS_MAX) return 'scr.products-registry.form.err.subsTooMany';
  return null;
}

export const hasErrors = (e: ProductErrors): boolean => Object.keys(e).length > 0;

/**
 * Backend 400 / 409 of POST|PUT /api/products -> field-level form errors (null = not a field problem: show the toast).
 * The server names the field in its message (`name: must be ...`, `Missing required field: owner`); the TEXT is never shown,
 * only the form's own message for that field. A 409 on create is the duplicate name (IntegrityError) or an exhausted slug.
 */
export function productErrorsFromApi(e: ApiError, creating: boolean): ProductErrors | null {
  if (e.kind === 'conflict' && creating) return { name: 'scr.products-registry.form.err.nameTaken' };
  if (e.kind !== 'validation' || !e.field) return null;
  switch (e.field) {
    case 'name':
      return { name: 'scr.products-registry.form.err.nameLong' };
    case 'owner':
      return { owner: 'scr.products-registry.form.err.ownerLong' };
    case 'ownerEmail':
      return { ownerEmail: 'scr.products-registry.form.err.emailInvalid' };
    case 'env':
      return { env: 'scr.products-registry.form.err.envLong' };
    case 'subscriptionIds':
      return { subscriptionIds: /each item/i.test(e.message) ? 'scr.products-registry.form.err.subLong' : 'scr.products-registry.form.err.subsRequired' };
    default:
      return null;
  }
}
