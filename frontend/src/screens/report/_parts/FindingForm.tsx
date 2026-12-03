import { useMemo, useRef, useState } from 'react';
import { useAiSettings } from '../../../lib/aiSettings';
import { defaultPriorityForSeverity, isKnownPriority, priorityCode, priorityLabel } from '../../../lib/priority';
import { useI18n } from '../../../i18n';
import { Banner, SeverityBadge, IdPill, SEV_BAR } from '../../../kit/data';
import { Button, Checkbox, Field, FileDropZone, FormSection, FORM_SPAN_FULL, IconButton, Input, Kbd, RadioGroup, Select, Textarea, useHotkeys } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { confirm, Drawer, DropdownMenu, type MenuEntry } from '../../../kit/overlays';
import { cx } from '../../../kit/shared/cx';
import { CATEGORIES, CATEGORY_LABELS, SEVERITIES, loc, type Category, type ExceptionKind, type Severity } from '../../../mocks';
import { BUILTIN_TEMPLATES, type SmartTemplate } from '../../../mocks/ext-report-core';
import { ORG_TEMPLATES } from '../../../mocks';
import { useAiImprove } from './useAiImprove';
import { EvidenceThumb } from './DetailTabs';
import { applyTemplate, blockedKinds, dirtySignature, emptyValues, formHints, isPriorityManual, newRow, validateForm, valuesFromFinding, withCategory, withSeverity, type FormErrors, type FormValues } from './formModel';
import { LIcon } from './icons';
import { KIND_LABEL, PRIORITY_OPTIONS, nextId, type WorkFinding } from './model';
import { OwnerCombobox } from './OwnerCombobox';
import { TemplateSlot } from './TemplateSlot';

const ORG_AS_TEMPLATES: SmartTemplate[] = ORG_TEMPLATES.filter((o) => o.active).map((o) => ({
  id: o.id,
  org: true,
  name: o.name,
  category: o.category,
  severity: o.severity,
  title: o.title,
  description: o.description,
  impact: o.impact,
  recommendations: o.recommendations.split('\n').map((l) => l.trim()).filter(Boolean),
  technical: [],
}));

const IDS = {
  title: 'ff-title',
  description: 'ff-description',
  impact: 'ff-impact',
  recommendations: 'ff-recommendations',
  reason: 'ff-reason',
  refUrl: 'ff-ref-url',
} as const;

/** Only the title can block a save (legacy rules), so it is the only field an error can point at. */
const ERROR_FIELD: Record<keyof FormErrors, string> = { title: IDS.title };

/** Package E seam: every AI wording button in this form goes through `useAiImprove` (here and for the exception reason below). */
function AiTextarea({ id, label, hint, value, onChange, rows = 4, error }: { id: string; label: string; hint?: string; value: string; onChange: (v: string) => void; rows?: number; error?: string | undefined }) {
  const ai = useAiImprove(value, onChange);
  return (
    <Field id={id} label={label} hint={hint} error={error} className={FORM_SPAN_FULL}>
      <Textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} actions={ai.button} dir="auto" className="text-[length:var(--fs-ui)]" />
      {ai.panel}
    </Field>
  );
}

export interface FindingDrawerProps {
  mode: 'add' | 'edit';
  finding: WorkFinding | null;
  all: readonly WorkFinding[];
  owners: string[];
  onSave: (values: FormValues) => void;
  onClose: () => void;
}

/**
 * Add / edit slide-over. Template picker with undo, auto ID by category, severity-driven priority with a lock hint,
 * AI wording on the long texts, a line-list editor for technical details (Reference pinned last), evidence drop zone,
 * an exception section, inline validation with a summary, an unsaved-changes guard and Ctrl+Enter to save.
 */
export function FindingDrawer({ mode, finding, all, owners, onSave, onClose }: FindingDrawerProps) {
  const { t, tp, lang, n } = useI18n();
  const aiEnabled = useAiSettings((st) => st.aiEnabled);
  const base = useMemo(() => {
    if (!finding) return emptyValues(all);
    const v = valuesFromFinding(finding);
    // "Duplicate": start from the finding but as a NEW one (fresh ID, no exception, no evidence).
    return mode === 'add' ? { ...v, id: nextId(finding.category, all), isException: false, exceptionReason: '', evidence: [] } : v;
  }, [finding, all, mode]);
  const [baseSig] = useState(() => dirtySignature(base));
  const [v, setV] = useState<FormValues>(base);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [applied, setApplied] = useState<{ name: string; before: FormValues } | null>(null);
  const [standard, setStandard] = useState('');
  // Legacy "other (free text)": explicit mode, so picking it with an empty text keeps the text box open.
  const [customPriority, setCustomPriority] = useState(() => !isKnownPriority(base.priority) && base.priority !== '');
  const closing = useRef(false);

  const set = (patch: Partial<FormValues>) => {
    setV((cur) => ({ ...cur, ...patch }));
    if (submitted) setErrors(validateForm({ ...v, ...patch }));
  };
  const dirty = dirtySignature(v) !== baseSig;

  const requestClose = async () => {
    if (closing.current) return;
    if (!dirty) return onClose();
    closing.current = true;
    const leave = await confirm({
      title: t('scr.report-finding-edit.unsaved.title'),
      message: t('scr.report-finding-edit.unsaved.body'),
      danger: true,
      confirmLabel: t('scr.report-finding-edit.unsaved.leave'),
      cancelLabel: t('scr.report-finding-edit.unsaved.stay'),
    });
    closing.current = false;
    if (leave) onClose();
  };

  const save = () => {
    const errs = validateForm(v);
    setErrors(errs);
    setSubmitted(true);
    const first = (Object.keys(errs) as Array<keyof FormErrors>)[0];
    if (first) {
      document.getElementById(ERROR_FIELD[first])?.focus();
      return;
    }
    onSave(v);
  };
  useHotkeys('mod+enter', save, { allowInInputs: true });

  const errorCount = Object.keys(errors).length;
  const hints = formHints(v);
  const blocked = blockedKinds(mode === 'edit' ? finding?.state : undefined);
  // BL-39: the priority follows the severity only while empty or still the old severity's default.
  const setSeverity = (severity: Severity) => {
    const next = withSeverity(v, severity);
    set({ severity: next.severity, priority: next.priority, priorityManual: next.priorityManual });
  };
  // The id follows the category (legacy findings.js 1083-1093): next free number of the new category, the original again when put back.
  const setCategory = (category: Category) => {
    const next = withCategory(v, category, mode, all, mode === 'edit' ? finding : null);
    set({ category: next.category, id: next.id });
  };

  const templateMenu: MenuEntry[] = useMemo(() => {
    const entries: MenuEntry[] = [];
    const cats = [...new Set(BUILTIN_TEMPLATES.map((b) => b.category))];
    for (const c of cats) {
      entries.push({ id: `l-${c}`, type: 'label', label: `${c} · ${loc(CATEGORY_LABELS[c], lang)}` });
      for (const b of BUILTIN_TEMPLATES.filter((x) => x.category === c)) entries.push({ id: b.id, label: b.name, description: b.title, onSelect: () => pick(b) });
    }
    entries.push({ id: 'sep', type: 'separator' }, { id: 'l-org', type: 'label', label: t('scr.report-finding-edit.template.org') });
    for (const o of ORG_AS_TEMPLATES) entries.push({ id: o.id, label: o.name, icon: <LIcon name="star" size={14} className="text-warning" />, description: o.title, onSelect: () => pick(o) });
    return entries;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, t, v, all]);

  function pick(tpl: SmartTemplate) {
    setApplied({ name: tpl.name, before: v });
    setV(applyTemplate(v, tpl, all, mode));
  }

  const addStandard = () => {
    const s = standard.trim();
    if (s && !v.standards.includes(s)) set({ standards: [...v.standards, s] });
    setStandard('');
  };
  const moveRow = (i: number, d: number) => {
    const next = [...v.technical];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j] as (typeof next)[number], next[i] as (typeof next)[number]];
    set({ technical: next });
  };
  const patchRow = (i: number, patch: Partial<(typeof v.technical)[number]>) => set({ technical: v.technical.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

  const reasonAi = useAiImprove(v.exceptionReason, (exceptionReason) => set({ exceptionReason }), { kind: 'reason' });
  // Custom free text (legacy "other"): a non-empty unknown value, or an empty one the user chose by hand.
  const priorityIsCustom = customPriority || (!isKnownPriority(v.priority) && v.priority !== '');
  const priorityText = (p: string) => priorityLabel(p, lang) || t('scr.report-finding-edit.field.priorityNone');

  return (
    <Drawer
      open
      onOpenChange={(o) => {
        if (!o) void requestClose();
      }}
      size="lg"
      title={mode === 'add' ? t('scr.report-finding-edit.title.add') : t('scr.report-finding-edit.title.edit')}
      headerExtra={
        <span className="flex items-center gap-2">
          <IdPill>{v.id}</IdPill>
          {mode === 'edit' && <SeverityBadge severity={v.severity} signal />}
        </span>
      }
      footer={
        <>
          <Button variant="primary" onClick={save}>
            {t('common.save')}
          </Button>
          <Button variant="secondary" onClick={() => void requestClose()}>
            {t('common.cancel')}
          </Button>
          <span className="ms-auto inline-flex items-center gap-1.5 text-sm text-muted">
            <Kbd>Ctrl</Kbd>
            <Kbd>Enter</Kbd>
            {t('scr.report-finding-edit.hint.save')}
          </span>
        </>
      }
    >
      <form
        className="flex flex-col gap-7"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {submitted && errorCount > 0 && (
          <Banner tone="danger" title={tp('scr.report-finding-edit.err.summary', errorCount)}>
            <ul className="mt-1 flex flex-col gap-0.5">
              {(Object.keys(errors) as Array<keyof FormErrors>).map((k) => (
                <li key={k}>
                  <button type="button" className="kit-focus rounded-sm text-start font-medium underline underline-offset-2" onClick={() => document.getElementById(ERROR_FIELD[k])?.focus()}>
                    {t(errors[k] as NonNullable<FormErrors[typeof k]>)}
                  </button>
                </li>
              ))}
            </ul>
          </Banner>
        )}

        {!aiEnabled && (
          <div data-testid="ai-off-banner">
            <Banner tone="info">{t('scr.report.ai.off')}</Banner>
          </div>
        )}

        {/* Package F seam: the template picker belongs at the top of the form body. Renders nothing today; the inline picker below moves into it. */}
        <TemplateSlot onApply={set} category={v.category} />

        <section aria-label={t('scr.report-finding-edit.template.label')} className="flex flex-col gap-3 rounded-lg border border-hairline bg-sunken p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col">
              <span className="text-md font-semibold text-heading">{t('scr.report-finding-edit.template.label')}</span>
              <span className="text-sm text-muted">{t('scr.report-finding-edit.template.hint')}</span>
            </div>
            <DropdownMenu
              items={templateMenu}
              align="end"
              aria-label={t('scr.report-finding-edit.template.label')}
              className="max-h-80 w-96"
              trigger={
                <Button variant="secondary" iconStart={<LIcon name="sparkle" size={16} />} iconEnd={<LIcon name="chevronDown" size={14} />}>
                  {t('scr.report-finding-edit.template.pick')}
                </Button>
              }
            />
          </div>
          {applied && (
            <Banner
              tone="success"
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  iconStart={<LIcon name="undo" size={14} />}
                  onClick={() => {
                    setV(applied.before);
                    setApplied(null);
                  }}
                >
                  {t('scr.report-finding-edit.template.undo')}
                </Button>
              }
            >
              {t('scr.report-finding-edit.template.applied', { name: applied.name })}
            </Banner>
          )}
        </section>

        <FormSection title={t('scr.report-finding-edit.section.basics')} columns={2}>
          <Field label={t('scr.report-finding-edit.field.id')} hint={mode === 'add' ? t('scr.report-finding-edit.field.idAuto') : finding && v.id !== finding.id ? t('scr.report-finding-edit.field.idFollows', { from: finding.id }) : t('scr.report-finding-edit.field.idFixed')}>
            <Input value={v.id} readOnly dir="ltr" className="font-mono" endAdornment={<Icon name="lock" width={14} height={14} />} />
          </Field>
          <Field label={t('scr.report-finding-edit.field.category')} required>
            <Select value={v.category} onValueChange={(c) => setCategory(c as Category)} options={CATEGORIES.map((c) => ({ value: c, label: `${c} · ${loc(CATEGORY_LABELS[c], lang)}` }))} />
          </Field>
          <Field label={t('scr.report-finding-edit.field.title')} required error={errors.title ? t(errors.title) : undefined} id={IDS.title} className={FORM_SPAN_FULL}>
            <Input value={v.title} onChange={(e) => set({ title: e.target.value })} dir="auto" placeholder={t('scr.report-finding-edit.field.titlePlaceholder')} />
          </Field>
          <Field label={t('scr.report-finding-edit.field.severity')} required>
            <Select
              value={v.severity}
              onValueChange={(s) => setSeverity(s as Severity)}
              options={SEVERITIES.map((s) => ({ value: s, label: t(`severity.${s}`), icon: <span aria-hidden="true" className={cx('size-2.5 rounded-pill', SEV_BAR[s])} /> }))}
            />
          </Field>
          <Field
            label={t('scr.report-finding-edit.field.priority')}
            hint={
              v.priorityManual ? (
                <span className="inline-flex flex-wrap items-center gap-x-2">
                  <LIcon name="lock" size={12} className="inline" /> {t('scr.report-finding-edit.field.priorityManual')}
                  <button type="button" className="kit-focus rounded-sm font-medium text-accent underline underline-offset-2" onClick={() => {
                    setCustomPriority(false);
                    set({ priorityManual: false, priority: defaultPriorityForSeverity(v.severity) });
                  }}>
                    {t('scr.report-finding-edit.field.priorityReset', { value: priorityText(defaultPriorityForSeverity(v.severity)) })}
                  </button>
                </span>
              ) : (
                t('scr.report-finding-edit.field.priorityAuto', { value: priorityText(defaultPriorityForSeverity(v.severity)) })
              )
            }
          >
            <div className="flex gap-2">
              <Select
                className="min-w-0 flex-1"
                value={priorityIsCustom ? 'custom' : v.priority === '' ? 'none' : v.priority}
                onValueChange={(p) => {
                  const priority = p === 'none' ? '' : p === 'custom' ? (priorityIsCustom ? v.priority : '') : p;
                  setCustomPriority(p === 'custom');
                  // Picking the severity's own default hands control back to the severity; anything else is a manual choice.
                  set({ priority, priorityManual: p === 'custom' || isPriorityManual(priority, v.severity) || (priority === '' && defaultPriorityForSeverity(v.severity) !== '') });
                }}
                options={[{ value: 'none', label: t('scr.report-finding-edit.field.priorityNone') }, ...PRIORITY_OPTIONS.map((p) => ({ value: p, label: `${priorityCode(p)} · ${priorityLabel(p, lang)}` })), { value: 'custom', label: t('scr.report-finding-edit.field.priorityCustom') }]}
              />
              {priorityIsCustom && <Input aria-label={t('scr.report-finding-edit.field.priorityCustom')} value={v.priority} onChange={(e) => set({ priorityManual: true, priority: e.target.value })} wrapperClassName="w-28" />}
            </div>
          </Field>
          <Field label={t('scr.report-finding-edit.field.owner')} className={FORM_SPAN_FULL}>
            <OwnerCombobox value={v.owner} onChange={(owner) => set({ owner })} owners={owners} placeholder={t('scr.report-finding-edit.field.ownerPlaceholder')} />
          </Field>
        </FormSection>

        <FormSection title={t('scr.report-finding-edit.section.texts')} columns={1}>
          <AiTextarea id={IDS.description} label={t('findings.detail.description')} value={v.description} onChange={(description) => set({ description })} rows={5} />
          <AiTextarea id={IDS.impact} label={t('findings.detail.impact')} value={v.impact} onChange={(impact) => set({ impact })} rows={3} />
          <AiTextarea id={IDS.recommendations} label={t('findings.detail.recommendations')} hint={t('scr.report-finding-edit.field.recommendationsHint')} value={v.recommendations} onChange={(recommendations) => set({ recommendations })} rows={4} />
        </FormSection>

        <FormSection title={t('scr.report-finding-edit.section.technical')} description={t('scr.report-finding-edit.technical.hint')} columns={1}>
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-2" role="list" aria-label={t('scr.report-finding-edit.section.technical')}>
            {v.technical.map((r, i) => (
              <div key={r.key} role="listitem" className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-2">
                <Input id={`ff-tech-${i}`} aria-label={`${t('scr.report-finding-edit.technical.label')} ${n(i + 1)}`} placeholder={t('scr.report-finding-edit.technical.label')} value={r.label} onChange={(e) => patchRow(i, { label: e.target.value })} />
                <Input aria-label={`${t('scr.report-finding-edit.technical.value')} ${n(i + 1)}`} placeholder={t('scr.report-finding-edit.technical.value')} value={r.value} onChange={(e) => patchRow(i, { value: e.target.value })} dir="ltr" className="font-mono" />
                <span className="flex items-center">
                  <IconButton size="sm" aria-label={t('scr.report-finding-edit.technical.up')} disabled={i === 0} onClick={() => moveRow(i, -1)}>
                    <LIcon name="chevronUp" size={16} />
                  </IconButton>
                  <IconButton size="sm" aria-label={t('scr.report-finding-edit.technical.down')} disabled={i === v.technical.length - 1} onClick={() => moveRow(i, 1)}>
                    <LIcon name="chevronDown" size={16} />
                  </IconButton>
                  <IconButton size="sm" aria-label={t('scr.report-finding-edit.technical.remove')} onClick={() => set({ technical: v.technical.filter((_, j) => j !== i) })}>
                    <LIcon name="trash" size={14} />
                  </IconButton>
                </span>
              </div>
            ))}
            </div>
            <div>
              <Button size="sm" variant="ghost" iconStart={<Icon name="plus" width={14} height={14} />} onClick={() => set({ technical: [...v.technical, newRow()] })} className="-ms-2 text-accent">
                {t('scr.report-finding-edit.technical.add')}
              </Button>
            </div>
            <div className="mt-1 grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-start gap-2 rounded-md border border-dashed border-hairline-strong bg-sunken p-2.5">
              <div className="flex flex-col gap-1">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-heading">
                  <LIcon name="pin" size={14} className="text-muted" />
                  Reference
                </span>
                <span className="text-xs text-muted">{t('scr.report-finding-edit.technical.pinned')}</span>
              </div>
              <div className="flex flex-col gap-2">
                <Input aria-label={t('scr.report-finding-edit.technical.refName')} placeholder={t('scr.report-finding-edit.technical.refName')} value={v.refName} onChange={(e) => set({ refName: e.target.value })} />
                <Field label={t('scr.report-finding-edit.technical.refUrl')} hideLabel hint={hints.refUrl ? t(hints.refUrl) : undefined} id={IDS.refUrl}>
                  <Input placeholder="https://" value={v.refUrl} onChange={(e) => set({ refUrl: e.target.value })} dir="ltr" className="font-mono" />
                </Field>
              </div>
              <span className="w-[88px]" aria-hidden="true" />
            </div>
          </div>
        </FormSection>

        <FormSection title={t('scr.report-finding-edit.section.standards')} columns={1}>
          <div className="flex flex-col gap-2">
            {v.standards.length > 0 && (
              <ul className="flex flex-wrap gap-2">
                {v.standards.map((s) => (
                  <li key={s} className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface ps-3 pe-1 text-md">
                    <bdi dir="auto">{s}</bdi>
                    <IconButton size="sm" aria-label={`${t('scr.report-finding-edit.standards.remove')}: ${s}`} onClick={() => set({ standards: v.standards.filter((x) => x !== s) })}>
                      <Icon name="x" width={14} height={14} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-2">
              <Input
                aria-label={t('scr.report-finding-edit.section.standards')}
                placeholder={t('scr.report-finding-edit.standards.placeholder')}
                value={standard}
                onChange={(e) => setStandard(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    addStandard();
                  }
                }}
                wrapperClassName="flex-1"
              />
              <Button variant="secondary" onClick={addStandard} disabled={!standard.trim()}>
                {t('scr.report-finding-edit.standards.add')}
              </Button>
            </div>
          </div>
        </FormSection>

        <FormSection title={t('scr.report-finding-edit.section.evidence')} columns={1}>
          {v.evidence.length > 0 && (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
              {v.evidence.map((e) => (
                <li key={e.id} className="group relative flex flex-col gap-1">
                  <EvidenceThumb e={e} />
                  <bdi dir="ltr" className="truncate font-mono text-xs text-muted">
                    {e.name}
                  </bdi>
                  <IconButton size="sm" variant="secondary" aria-label={`${t('scr.report-findings.evidence.remove')}: ${e.name}`} onClick={() => set({ evidence: v.evidence.filter((x) => x.id !== e.id) })} className="absolute end-1 top-1">
                    <LIcon name="trash" size={14} />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
          <FileDropZone value={v.files} onChange={(files) => set({ files })} multiple maxFiles={10} accept={['image/png', 'image/jpeg']} maxSize={10 * 1024 * 1024} pasteScope="document" hint={t('scr.report-findings.evidence.hint')} />
        </FormSection>

        <section aria-label={t('scr.report-finding-edit.section.exception')} className={cx('flex flex-col gap-4 rounded-lg border p-4', v.isException ? 'border-accent bg-accent-tint' : 'border-hairline bg-sunken')}>
          <Checkbox checked={v.isException} onCheckedChange={(isException) => set({ isException })} label={<span className="text-md font-semibold text-heading">{t('scr.report-finding-edit.exception.toggle')}</span>} description={t('scr.report-finding-edit.exception.toggleHint')} />
          {v.isException && (
            <div className="flex flex-col gap-4">
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium text-heading">{t('scr.report-finding-edit.exception.kind')}</legend>
                <RadioGroup aria-label={t('scr.report-finding-edit.exception.kind')} orientation="horizontal" value={v.exceptionKind} onValueChange={(k) => set({ exceptionKind: k as ExceptionKind })} options={(['exclude', 'acknowledge', 'temporary'] as const).map((k) => ({ value: k, label: t(KIND_LABEL[k]), disabled: blocked.includes(k), ...(blocked.includes(k) ? { description: t('scr.report-findings.switch.tempBlocked') } : {}) }))} />
              </fieldset>
              {v.exceptionKind === 'temporary' ? (
                <p className="text-sm text-muted">{t('scr.report-finding-edit.exception.tempNoReason')}</p>
              ) : (
                <Field id={IDS.reason} label={t('scr.report-findings.reason.label')} hint={hints.exceptionReason ? t(hints.exceptionReason) : t('scr.report-findings.reason.hint')}>
                  <Textarea rows={3} value={v.exceptionReason} onChange={(e) => set({ exceptionReason: e.target.value })} actions={reasonAi.button} dir="auto" />
                  {reasonAi.panel}
                </Field>
              )}
            </div>
          )}
        </section>
      </form>
    </Drawer>
  );
}
