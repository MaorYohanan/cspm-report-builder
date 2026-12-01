import type { MessageKey } from '../../../i18n';
import type { ProductInput } from './store';

export type ProductErrors = Partial<Record<'name' | 'owner' | 'ownerEmail', MessageKey>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUB_ID = /^[A-Za-z0-9._/:-]+$/;
export const NAME_MAX = 60;
export const SUB_MAX = 128;

/** Name must be unique among the other products (case-insensitive). */
export function validateProduct(values: ProductInput, otherNames: readonly string[]): ProductErrors {
  const errors: ProductErrors = {};
  const name = values.name.trim();
  if (!name) errors.name = 'scr.products-registry.form.err.nameRequired';
  else if (name.length > NAME_MAX) errors.name = 'scr.products-registry.form.err.nameLong';
  else if (otherNames.some((n) => n.toLowerCase() === name.toLowerCase())) errors.name = 'scr.products-registry.form.err.nameTaken';
  if (!values.owner.trim()) errors.owner = 'scr.products-registry.form.err.ownerRequired';
  const email = values.ownerEmail.trim();
  if (email && !EMAIL.test(email)) errors.ownerEmail = 'scr.products-registry.form.err.emailInvalid';
  return errors;
}

/** Validation of one subscription id typed into the multi-input. */
export function validateSubscriptionId(raw: string, existing: readonly string[]): MessageKey | null {
  const id = raw.trim();
  if (!id) return 'scr.products-registry.form.err.subEmpty';
  if (id.length > SUB_MAX) return 'scr.products-registry.form.err.subLong';
  if (!SUB_ID.test(id)) return 'scr.products-registry.form.err.subFormat';
  if (existing.includes(id)) return 'scr.products-registry.form.err.subDuplicate';
  return null;
}

export const hasErrors = (e: ProductErrors): boolean => Object.keys(e).length > 0;
