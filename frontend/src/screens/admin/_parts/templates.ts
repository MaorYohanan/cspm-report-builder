import type { FullTemplate } from '../../../mocks/ext-governance-admin';

export type TemplateDraft = Omit<FullTemplate, 'id' | 'createdAt' | 'createdBy'>;

export const EMPTY_TEMPLATE: TemplateDraft = {
  name: '',
  category: 'CSPM',
  severity: 'medium',
  title: '',
  description: '',
  impact: '',
  recommendations: '',
  technical: '',
  policies: '',
  priority: 'P3',
  owner: '',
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
  technical: t.technical,
  policies: t.policies,
  priority: t.priority,
  owner: t.owner,
  active: t.active,
});

export type TemplateProblem = 'empty' | 'tooLong' | 'duplicate';
export interface TemplateErrors {
  name: TemplateProblem | null;
  title: TemplateProblem | null;
}

export function validateTemplate(draft: TemplateDraft, all: readonly FullTemplate[], ignoreId: string | null): TemplateErrors {
  const name = draft.name.trim();
  const title = draft.title.trim();
  return {
    name: !name ? 'empty' : name.length > 200 ? 'tooLong' : all.some((x) => x.id !== ignoreId && x.name.trim().toLowerCase() === name.toLowerCase()) ? 'duplicate' : null,
    title: !title ? 'empty' : title.length > 500 ? 'tooLong' : null,
  };
}

