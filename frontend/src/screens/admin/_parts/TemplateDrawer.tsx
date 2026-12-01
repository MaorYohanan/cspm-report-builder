import { useMemo, useRef, useState } from 'react';
import { useI18n, type MessageKey } from '../../../i18n';
import { CategoryBadge, SeverityBadge } from '../../../kit/data';
import { Button, Field, Input, Select, Switch, Textarea } from '../../../kit/forms';
import { Drawer, confirm } from '../../../kit/overlays';
import { CATEGORIES, PRIORITIES, SEVERITIES, type Category, type Priority, type Severity } from '../../../mocks';
import type { FullTemplate } from '../../../mocks/ext-governance-admin';
import { EMPTY_TEMPLATE, draftOfTemplate, validateTemplate, type TemplateDraft, type TemplateProblem } from './templates';
import { LtrTitle } from '../../governance/_parts/common/bits';

export interface TemplateDrawerProps {
  open: boolean;
  session: number;
  onOpenChange: (open: boolean) => void;
  template: FullTemplate | null;
  all: readonly FullTemplate[];
  onSave: (draft: TemplateDraft, editingId: string | null) => void;
}

export function TemplateDrawer({ open, session, onOpenChange, template, all, onSave }: TemplateDrawerProps) {
  const { t } = useI18n();
  const initial = useMemo<TemplateDraft>(() => (template ? draftOfTemplate(template) : EMPTY_TEMPLATE), [template]);
  const [draft, setDraft] = useState<TemplateDraft>(initial);
  const [seen, setSeen] = useState(session);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  if (seen !== session) {
    setSeen(session);
    setDraft(initial);
    setSubmitted(false);
    setSaving(false);
  }

  const errors = validateTemplate(draft, all, template?.id ?? null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const patch = (p: Partial<TemplateDraft>) => setDraft((d) => ({ ...d, ...p }));
  const err = (p: TemplateProblem | null, kind: 'name' | 'title') => (p && submitted ? t(`scr.admin-templates.err.${kind}.${p}` as MessageKey) : undefined);

  const requestClose = async (next: boolean) => {
    if (next || !dirty || saving) return onOpenChange(next);
    const discard = await confirm({ title: t('scr.ga.unsaved.title'), message: t('scr.ga.unsaved.body'), danger: true, confirmLabel: t('scr.ga.unsaved.confirm'), cancelLabel: t('scr.ga.unsaved.keep') });
    if (discard) onOpenChange(false);
  };

  const submit = () => {
    setSubmitted(true);
    if (errors.name || errors.title) {
      (errors.name ? nameRef : titleRef).current?.focus();
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      setSaving(false);
      onSave(draft, template?.id ?? null);
    }, 300);
  };

  return (
    <Drawer
      open={open}
      onOpenChange={(o) => void requestClose(o)}
      size="lg"
      title={template ? t('scr.admin-templates.drawer.editTitle') : t('scr.admin-templates.drawer.newTitle')}
      description={t('scr.admin-templates.drawer.description')}
      footer={
        <>
          <Button variant="primary" loading={saving} onClick={submit}>
            {template ? t('scr.ga.save') : t('scr.admin-templates.drawer.create')}
          </Button>
          <Button variant="ghost" onClick={() => void requestClose(false)}>
            {t('scr.ga.cancel')}
          </Button>
        </>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <PickerPreview draft={draft} />

        <section aria-label={t('scr.admin-templates.drawer.identity')} className="flex flex-col gap-4">
          <Field label={t('scr.admin-templates.field.name')} required error={err(errors.name, 'name')} hint={t('scr.admin-templates.field.nameHint')}>
            <Input ref={nameRef} maxLength={220} value={draft.name} onChange={(e) => patch({ name: e.target.value })} />
          </Field>
          <div className="grid grid-cols-3 gap-4">
            <Field label={t('scr.admin-templates.field.category')}>
              <Select value={draft.category} onValueChange={(v) => patch({ category: v as Category })} options={CATEGORIES.map((c) => ({ value: c, label: c }))} />
            </Field>
            <Field label={t('scr.admin-templates.field.severity')}>
              <Select value={draft.severity} onValueChange={(v) => patch({ severity: v as Severity })} options={SEVERITIES.map((s) => ({ value: s, label: t(`severity.${s}`) }))} />
            </Field>
            <Field label={t('scr.admin-templates.field.priority')}>
              <Select value={draft.priority} onValueChange={(v) => patch({ priority: v as Priority })} options={PRIORITIES.map((p) => ({ value: p, label: p }))} />
            </Field>
          </div>
          <Field label={t('scr.admin-templates.field.owner')} showOptional>
            <Input value={draft.owner} onChange={(e) => patch({ owner: e.target.value })} />
          </Field>
        </section>

        <section aria-label={t('scr.admin-templates.drawer.content')} className="flex flex-col gap-4">
          <Field label={t('scr.admin-templates.field.title')} required error={err(errors.title, 'title')} hint={t('scr.admin-templates.field.titleHint')}>
            <Input ref={titleRef} dir="ltr" spellCheck={false} className="text-start" maxLength={520} value={draft.title} onChange={(e) => patch({ title: e.target.value })} />
          </Field>
          <Field label={t('scr.admin-templates.field.description')} showOptional hint={t('scr.admin-templates.field.placeholdersHint')}>
            <Textarea dir="auto" rows={3} value={draft.description} onChange={(e) => patch({ description: e.target.value })} />
          </Field>
          <Field label={t('scr.admin-templates.field.impact')} showOptional>
            <Textarea dir="auto" rows={2} value={draft.impact} onChange={(e) => patch({ impact: e.target.value })} />
          </Field>
          <Field label={t('scr.admin-templates.field.recommendations')} showOptional>
            <Textarea dir="auto" rows={3} value={draft.recommendations} onChange={(e) => patch({ recommendations: e.target.value })} />
          </Field>
          <Field label={t('scr.admin-templates.field.technical')} showOptional hint={t('scr.admin-templates.field.technicalHint')}>
            <Textarea dir="ltr" spellCheck={false} rows={3} className="font-mono text-sm" value={draft.technical} onChange={(e) => patch({ technical: e.target.value })} />
          </Field>
          <Field label={t('scr.admin-templates.field.policies')} showOptional>
            <Textarea dir="ltr" spellCheck={false} rows={2} className="text-start" value={draft.policies} onChange={(e) => patch({ policies: e.target.value })} />
          </Field>
        </section>

        <Switch label={t('scr.admin-templates.field.active')} description={t('scr.admin-templates.field.activeHint')} checked={draft.active} onCheckedChange={(v) => patch({ active: v })} />
      </form>
    </Drawer>
  );
}

/** How the template appears in the finding form's template picker: star-prefixed, with category, severity and title. */
function PickerPreview({ draft }: { draft: TemplateDraft }) {
  const { t } = useI18n();
  return (
    <section aria-label={t('scr.admin-templates.preview.title')} className="rounded-lg border border-hairline bg-sunken p-4">
      <h3 className="text-sm font-semibold text-muted">{t('scr.admin-templates.preview.title')}</h3>
      <div role="presentation" className="mt-2 rounded-md border border-control bg-input p-1 shadow-1">
        <div data-testid="picker-preview" className="flex items-start gap-2.5 rounded-sm bg-selected px-2.5 py-2">
          <span aria-hidden="true" className="mt-0.5 text-md leading-none text-accent">
            ★
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate text-[length:var(--fs-ui)] font-medium text-heading">
              <bdi dir="auto">{draft.name.trim() || t('scr.admin-templates.preview.noName')}</bdi>
            </span>
            <span className="flex flex-wrap items-center gap-1.5">
              <CategoryBadge code={draft.category} />
              <SeverityBadge severity={draft.severity} />
              {!draft.active && <span className="text-xs text-muted">{t('scr.admin-templates.preview.hidden')}</span>}
            </span>
            {draft.title.trim() && <LtrTitle className="text-xs text-muted">{draft.title}</LtrTitle>}
          </span>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted">{draft.active ? t('scr.admin-templates.preview.visible') : t('scr.admin-templates.preview.hiddenNote')}</p>
    </section>
  );
}
