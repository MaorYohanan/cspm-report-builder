import { useMemo, useRef, useState } from 'react';
import type { OrgTemplateLive } from '../../../api/domain';
import { messageKeyOf } from '../../../api/errorMessages';
import { isApiError } from '../../../api/errors';
import { useI18n, type MessageKey } from '../../../i18n';
import { Banner, CategoryBadge, SeverityBadge } from '../../../kit/data';
import { Button, Field, Input, Select, Switch, Textarea } from '../../../kit/forms';
import { Drawer, confirm } from '../../../kit/overlays';
import { CATEGORIES, SEVERITIES, type Category, type Severity } from '../../../mocks';
import { EMPTY_TEMPLATE, NAME_MAX, TITLE_MAX, draftOfTemplate, validateTemplate, type TemplateDraft, type TemplateProblem } from './templates';
import { LtrTitle } from '../../governance/_parts/common/bits';

export interface TemplateDrawerProps {
  open: boolean;
  session: number;
  onOpenChange: (open: boolean) => void;
  template: OrgTemplateLive | null;
  /** A NEW template that starts from these values (Duplicate): nothing is written until Save. */
  seed?: TemplateDraft | null;
  all: readonly OrgTemplateLive[];
  /** Rejects with an ApiError when the server refuses: its field errors are shown under the fields, the rest in a banner. */
  onSave: (draft: TemplateDraft, editingId: string | null) => Promise<void>;
}

/** What the server said about the last save: the field it refused (name / title) and the message of the error. */
interface ServerProblem {
  field: string | null;
  message: MessageKey;
}

export function TemplateDrawer({ open, session, onOpenChange, template, seed = null, all, onSave }: TemplateDrawerProps) {
  const { t } = useI18n();
  const initial = useMemo<TemplateDraft>(() => (template ? draftOfTemplate(template) : (seed ?? EMPTY_TEMPLATE)), [template, seed]);
  const [draft, setDraft] = useState<TemplateDraft>(initial);
  const [seen, setSeen] = useState(session);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<ServerProblem | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  if (seen !== session) {
    setSeen(session);
    setDraft(initial);
    setSubmitted(false);
    setSaving(false);
    setProblem(null);
  }

  const errors = validateTemplate(draft, all, template?.id ?? null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const patch = (p: Partial<TemplateDraft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setProblem(null);
  };
  const err = (p: TemplateProblem | null, kind: 'name' | 'title') => {
    if (p && submitted) return t(`scr.admin-templates.err.${kind}.${p}` as MessageKey);
    return problem?.field === kind ? t(problem.message) : undefined;
  };

  const requestClose = async (next: boolean) => {
    if (next || !dirty || saving) return onOpenChange(next);
    const discard = await confirm({ title: t('scr.ga.unsaved.title'), message: t('scr.ga.unsaved.body'), danger: true, confirmLabel: t('scr.ga.unsaved.confirm'), cancelLabel: t('scr.ga.unsaved.keep') });
    if (discard) onOpenChange(false);
  };

  const submit = async () => {
    if (saving) return;
    setSubmitted(true);
    if (errors.name || errors.title) {
      (errors.name ? nameRef : titleRef).current?.focus();
      return;
    }
    setSaving(true);
    setProblem(null);
    try {
      await onSave(draft, template?.id ?? null);
    } catch (e) {
      const field = isApiError(e) ? (e.field ?? null) : null;
      setProblem({ field, message: messageKeyOf(e) });
      if (field === 'name' || field === 'title') (field === 'name' ? nameRef : titleRef).current?.focus();
    } finally {
      setSaving(false);
    }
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
          <Button variant="primary" loading={saving} onClick={() => void submit()}>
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
          void submit();
        }}
      >
        {problem && (problem.field === null || problem.field === 'category' || problem.field === 'severity') && (
          <Banner tone="danger">
            {t(problem.message)}
          </Banner>
        )}
        {!template && seed && <Banner tone="info">{t('scr.admin-templates.drawer.copyHint')}</Banner>}
        <PickerPreview draft={draft} isNew={!template} />

        <section aria-label={t('scr.admin-templates.drawer.identity')} className="flex flex-col gap-4">
          <Field label={t('scr.admin-templates.field.name')} required error={err(errors.name, 'name')} hint={t('scr.admin-templates.field.nameHint')}>
            <Input ref={nameRef} maxLength={NAME_MAX + 20} value={draft.name} onChange={(e) => patch({ name: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('scr.admin-templates.field.category')}>
              <Select value={draft.category} onValueChange={(v) => patch({ category: v as Category })} options={CATEGORIES.map((c) => ({ value: c, label: c }))} />
            </Field>
            <Field label={t('scr.admin-templates.field.severity')}>
              <Select value={draft.severity} onValueChange={(v) => patch({ severity: v as Severity })} options={SEVERITIES.map((s) => ({ value: s, label: t(`severity.${s}`) }))} />
            </Field>
          </div>
        </section>

        <section aria-label={t('scr.admin-templates.drawer.content')} className="flex flex-col gap-4">
          <Field label={t('scr.admin-templates.field.title')} required error={err(errors.title, 'title')} hint={t('scr.admin-templates.field.titleHint')}>
            <Input ref={titleRef} dir="ltr" spellCheck={false} className="text-start" maxLength={TITLE_MAX + 20} value={draft.title} onChange={(e) => patch({ title: e.target.value })} />
          </Field>
          <Field label={t('scr.admin-templates.field.description')} showOptional >
            <Textarea dir="auto" rows={3} value={draft.description} onChange={(e) => patch({ description: e.target.value })} />
          </Field>
          <Field label={t('scr.admin-templates.field.impact')} showOptional>
            <Textarea dir="auto" rows={2} value={draft.impact} onChange={(e) => patch({ impact: e.target.value })} />
          </Field>
          <Field label={t('scr.admin-templates.field.recommendations')} showOptional>
            <Textarea dir="auto" rows={3} value={draft.recommendations} onChange={(e) => patch({ recommendations: e.target.value })} />
          </Field>
        </section>

        {template && <Switch label={t('scr.admin-templates.field.active')} description={t('scr.admin-templates.field.activeHint')} checked={draft.active} onCheckedChange={(v) => patch({ active: v })} />}
      </form>
    </Drawer>
  );
}

/** How the template appears in the finding form's template picker: star-prefixed, with category, severity and title. */
function PickerPreview({ draft, isNew }: { draft: TemplateDraft; isNew: boolean }) {
  const { t } = useI18n();
  // The server creates every template active: a new one is always visible, only an existing one can be switched off.
  const active = isNew || draft.active;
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
              {!active && <span className="text-xs text-muted">{t('scr.admin-templates.preview.hidden')}</span>}
            </span>
            {draft.title.trim() && <LtrTitle className="text-xs text-muted">{draft.title}</LtrTitle>}
          </span>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted">{active ? t('scr.admin-templates.preview.visible') : t('scr.admin-templates.preview.hiddenNote')}</p>
    </section>
  );
}
