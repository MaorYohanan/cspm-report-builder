import type { FullTemplate } from '../../../mocks/ext-governance-admin';

/** Editable fields = the fields the API stores (no priority, owner, technical details or policies). */
export type TemplateDraft = Omit<FullTemplate, 'id' | 'createdAt'>;

export const EMPTY_TEMPLATE: TemplateDraft = {
  name: '',
  category: 'CSPM',
  severity: 'medium',
  title: '',
  description: '',
  impact: '',
  recommendations: '',
  active: true,
};

export const draftOfTemplate = (t: FullTemplate): TemplateDraft => ({
  name: t.name,
  category: t.category,
  severity: t.severity,
  title: t.title,
  description: t.description,
  impact: t.impact,
  recommendations: t.recommendations,
  active: t.active,
});

export type TemplateProblem = 'empty' | 'tooLong' | 'duplicate';
export interface TemplateErrors {
  name: TemplateProblem | null;
  title: TemplateProblem | null;
}

/**
 * The name must be unique by EXACT match after trimming (the server compares `name == name`, auth.py lines 304 and 354, no case folding).
 * The 200 / 500 length limits are client-side only (the server does not check them) but a longer value would fail in the database.
 */
export function validateTemplate(draft: TemplateDraft, all: readonly FullTemplate[], ignoreId: string | null): TemplateErrors {
  const name = draft.name.trim();
  const title = draft.title.trim();
  return {
    name: !name ? 'empty' : name.length > 200 ? 'tooLong' : all.some((x) => x.id !== ignoreId && x.name.trim() === name) ? 'duplicate' : null,
    title: !title ? 'empty' : title.length > 500 ? 'tooLong' : null,
  };
}

