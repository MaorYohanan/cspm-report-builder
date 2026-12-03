import type { OrgTemplateInput, OrgTemplateLive } from '../../../api/domain';

/** Editable fields = the fields the API stores (no priority, owner, technical details or policies). */
export type TemplateDraft = OrgTemplateInput;

/** The database columns (`FindingTemplate.name` String(200), `.title` String(500)): the server checks them too (400 `too_long`, BL-66); the form checks first. */
export const NAME_MAX = 200;
export const TITLE_MAX = 500;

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

export const draftOfTemplate = (t: OrgTemplateLive): TemplateDraft => ({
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
 * The 200 / 500 length limits are checked here first; the server repeats them (400 `too_long` with the field, shown under the same field).
 */
export function validateTemplate(draft: TemplateDraft, all: readonly Pick<OrgTemplateLive, 'id' | 'name'>[], ignoreId: string | null): TemplateErrors {
  const name = draft.name.trim();
  const title = draft.title.trim();
  return {
    name: !name ? 'empty' : name.length > NAME_MAX ? 'tooLong' : all.some((x) => x.id !== ignoreId && x.name.trim() === name) ? 'duplicate' : null,
    title: !title ? 'empty' : title.length > TITLE_MAX ? 'tooLong' : null,
  };
}

