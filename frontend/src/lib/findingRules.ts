/**
 * Finding validation, legacy rules (decision 2026-12-01 #1b):
 *  - ONLY the finding id and the title are required.
 *  - Description, impact and recommendations are optional.
 *  - An exception reason is a hint, never blocks a save; a temporary exception needs no reason either.
 *  - Imported and memory-restored findings must always be saveable (they may lack any optional field).
 */
export type FindingRequiredError = 'id' | 'title';

export interface FindingRequiredInput {
  id: string;
  title: string;
}

/** The complete set of blocking errors for a finding. Empty object = saveable. */
export function validateFindingRequired(v: FindingRequiredInput): Partial<Record<FindingRequiredError, true>> {
  const errors: Partial<Record<FindingRequiredError, true>> = {};
  if (!v.id.trim()) errors.id = true;
  if (!v.title.trim()) errors.title = true;
  return errors;
}

export const isFindingSaveable = (v: FindingRequiredInput): boolean => Object.keys(validateFindingRequired(v)).length === 0;

/** Non-blocking hints the form may show: the reason of a dismissal (any kind) is advisory only. */
export function findingHints(v: { isException: boolean; exceptionReason: string }): { exceptionReason: boolean } {
  return { exceptionReason: v.isException && v.exceptionReason.trim() === '' };
}
