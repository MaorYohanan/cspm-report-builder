import { useMemo, useRef, useState } from 'react';
import { useDataMode } from '../../../api/dataMode';
import { messageKeyOf } from '../../../api/errorMessages';
import { duplicateRuleId, ruleFieldErrors, type RuleFieldErrors } from '../../../data';
import { useI18n, type MessageKey } from '../../../i18n';
import { Banner, IdPill } from '../../../kit/data';
import { Button, Field, Input, SegmentedControl, Select, Switch } from '../../../kit/forms';
import { Drawer, confirm, toast } from '../../../kit/overlays';
import { FINDINGS, RULE_OPERATORS, RULE_TYPES, WIZ_QUERY_TYPES, type FilterRule, type RuleOperator, type StoredRuleType } from '../../../mocks';
import { GIcon } from './common/GIcon';
import { Mono } from './common/bits';
import { RuleValuesEditor } from './RuleValuesEditor';
import { EMPTY_DRAFT, draftOf, hasErrors, isLegacyPath, isPair, previewRule, secondKeyOf, validateDraft, type DraftErrors, type RuleDraft } from './rules';

export interface RuleDrawerProps {
  open: boolean;
  /** Incremented by the parent on every opening: the form restarts from `rule`. */
  session: number;
  onOpenChange: (open: boolean) => void;
  /** The rule being edited, or null for a new rule. */
  rule: FilterRule | null;
  rules: readonly FilterRule[];
  /** Saves the draft. REJECTS with the write's ApiError: the drawer shows a field error / the duplicate banner / a toast and stays open. */
  onSave: (draft: RuleDraft, editingId: string | null) => Promise<void>;
  /** Duplicate flow: enable the existing disabled rule instead of creating a second one. Handles its own errors (toast) and never rejects. */
  onEnableExisting: (id: string) => Promise<void>;
}

export function RuleDrawer({ open, session, onOpenChange, rule, rules, onSave, onEnableExisting }: RuleDrawerProps) {
  const { t, n } = useI18n();
  const live = useDataMode() === 'live';
  const initial = useMemo<RuleDraft>(() => (rule ? draftOf(rule) : EMPTY_DRAFT), [rule]);
  const [draft, setDraft] = useState<RuleDraft>(initial);
  const [seen, setSeen] = useState(session);
  const [touched, setTouched] = useState({ pattern: false, second: false });
  const [conflict, setConflict] = useState<FilterRule | null>(null);
  /** The server's verdict on the last submit, per form field; cleared as soon as the draft changes. */
  const [serverErrors, setServerErrors] = useState<RuleFieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const patternRef = useRef<HTMLInputElement>(null);
  const valuesRef = useRef<HTMLDivElement>(null);

  if (seen !== session) {
    setSeen(session);
    setDraft(initial);
    setTouched({ pattern: false, second: false });
    setConflict(null);
    setServerErrors({});
    setSaving(false);
    setEnabling(false);
  }

  const errors = validateDraft(draft);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const pair = isPair(draft.type);
  const secondKey = secondKeyOf(draft.type);
  const pathTypes = WIZ_QUERY_TYPES.filter((q) => q.supportsPath).length;

  /** The legacy `path` type is offered only while editing a rule that already has it: the UI never creates a new one. */
  const typeOptions: readonly StoredRuleType[] = rule?.type === 'path' ? [...RULE_TYPES, 'path'] : RULE_TYPES;
  const patch = (p: Partial<RuleDraft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setConflict(null);
    setServerErrors({});
  };
  /** Switching to a pair type starts with one empty value on the rule's method; switching away drops the values. */
  const changeType = (type: StoredRuleType) =>
    patch({ type, seconds: isPair(type) ? (draft.seconds.length ? draft.seconds : [{ operator: draft.operator, value: '' }]) : [] });

  const requestClose = async (next: boolean) => {
    if (next || !dirty || saving) return onOpenChange(next);
    const discard = await confirm({ title: t('scr.ga.unsaved.title'), message: t('scr.ga.unsaved.body'), danger: true, confirmLabel: t('scr.ga.unsaved.confirm'), cancelLabel: t('scr.ga.unsaved.keep') });
    if (discard) onOpenChange(false);
  };

  /** The server said no: a duplicate (offer the existing rule), a field problem (under the field), or something else (toast; the drawer stays open). */
  const rejected = (e: unknown) => {
    const existing = rules.find((r) => r.id === duplicateRuleId(e));
    if (existing) {
      setConflict(existing);
      return;
    }
    const fields = ruleFieldErrors(e, pair);
    if (fields) {
      setServerErrors(fields);
      (fields.pattern || fields.type || fields.operator ? patternRef : valuesRef).current?.querySelector('input')?.focus();
      return;
    }
    toast.error(t(messageKeyOf(e)));
  };

  const submit = async () => {
    if (saving) return;
    setTouched({ pattern: true, second: true });
    if (hasErrors(errors)) {
      (errors.pattern ? patternRef : valuesRef).current?.querySelector('input')?.focus();
      return;
    }
    setSaving(true);
    setServerErrors({});
    try {
      await onSave(draft, rule?.id ?? null);
    } catch (e) {
      rejected(e);
    } finally {
      setSaving(false);
    }
  };

  const enableExisting = async (id: string) => {
    setEnabling(true);
    try {
      await onEnableExisting(id);
    } finally {
      setEnabling(false);
    }
  };

  const errText = (problem: DraftErrors['pattern'], shown: boolean) => (problem && shown ? t(`scr.gov-filter-rules.err.${problem}` as MessageKey) : undefined);
  const legacy = isLegacyPath(draft.type);
  const patternLabel = draft.type === 'category' ? t('scr.gov-filter-rules.field.category') : legacy ? t('scr.gov-filter-rules.field.path') : t('scr.gov-filter-rules.field.title');
  const placeholderFor = (op: RuleOperator, kind: 'title' | 'category' | 'path') => {
    if (op === 'regex') return kind === 'category' ? '^(CSPM|KSPM)$' : '^Default network (exists|found)$';
    return { title: 'Default network exists', category: 'EOLM', path: 'docs/' }[kind];
  };
  const pairListError =
    errors.second && (touched.second || errors.second === 'pairTooLong' || errors.second === 'tooManyValues')
      ? t(`scr.gov-filter-rules.err.${errors.second}` as MessageKey)
      : serverErrors.second
        ? t(serverErrors.second)
        : undefined;

  // The preview runs over the DEMO findings (the report workspace is not read here): live data must not claim a match count from them.
  const preview = useMemo(() => (live || hasErrors(errors) || !draft.pattern.trim() || (pair && draft.seconds.some((s) => !s.value.trim())) ? null : previewRule(draft, FINDINGS)), [live, draft, errors, pair]);

  return (
    <Drawer
      open={open}
      onOpenChange={(o) => void requestClose(o)}
      size="lg"
      title={rule ? t('scr.gov-filter-rules.drawer.editTitle') : t('scr.gov-filter-rules.drawer.newTitle')}
      description={t('scr.gov-filter-rules.drawer.description')}
      footer={
        <>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>
            {rule ? t('scr.ga.save') : t('scr.gov-filter-rules.drawer.create')}
          </Button>
          <Button variant="ghost" onClick={() => void requestClose(false)}>
            {t('scr.ga.cancel')}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-6"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {conflict && (
          <Banner
            tone="warning"
            title={t('scr.gov-filter-rules.dup.title')}
            action={
              conflict.active ? undefined : (
                <Button size="sm" variant="secondary" loading={enabling} onClick={() => void enableExisting(conflict.id)}>
                  {t('scr.gov-filter-rules.dup.enable')}
                </Button>
              )
            }
          >
            <p>{conflict.active ? t('scr.gov-filter-rules.dup.activeBody') : t('scr.gov-filter-rules.dup.disabledBody')}</p>
            <p className="mt-1.5">
              <Mono>{conflict.pattern}</Mono>
            </p>
          </Banner>
        )}

        <section className="flex flex-col gap-4" aria-label={t('scr.gov-filter-rules.drawer.matchSection')}>
          <Field label={t('scr.gov-filter-rules.drawer.type')} hint={t(`scr.gov-filter-rules.typeHint.${draft.type}` as MessageKey)} error={serverErrors.type ? t(serverErrors.type) : undefined}>
            <Select
              value={draft.type}
              onValueChange={(v) => changeType(v as StoredRuleType)}
              options={typeOptions.map((v) => ({ value: v, label: t(`scr.gov-filter-rules.type.${v}` as MessageKey) }))}
            />
          </Field>

          <Field label={pair ? t('scr.gov-filter-rules.drawer.operatorTitle') : t('scr.gov-filter-rules.drawer.operator')} hint={t(`scr.gov-filter-rules.opHint.${draft.operator}` as MessageKey)} error={serverErrors.operator ? t(serverErrors.operator) : undefined}>
            <SegmentedControl
              aria-label={t('scr.gov-filter-rules.drawer.operator')}
              value={draft.operator}
              onValueChange={(v) => patch({ operator: v as RuleOperator })}
              options={RULE_OPERATORS.map((v) => ({ value: v, label: t(`scr.gov-filter-rules.op.${v}` as MessageKey) }))}
              fullWidth
            />
          </Field>

          <Field label={patternLabel} required error={errText(errors.pattern, touched.pattern) ?? (serverErrors.pattern ? t(serverErrors.pattern) : undefined)} hint={draft.operator === 'regex' ? t('scr.gov-filter-rules.drawer.regexHint') : undefined}>
            <Input
              ref={patternRef}
              dir="ltr"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              className="font-mono text-start"
              placeholder={placeholderFor(draft.operator, draft.type === 'category' ? 'category' : legacy ? 'path' : 'title')}
              value={draft.pattern}
              onChange={(e) => patch({ pattern: e.target.value })}
              onBlur={() => setTouched((x) => ({ ...x, pattern: true }))}
            />
          </Field>

          {pair && secondKey && (
            <div ref={valuesRef} className="flex flex-col gap-1.5">
              <RuleValuesEditor
                kind={secondKey}
                values={draft.seconds}
                onChange={(seconds) => patch({ seconds })}
                defaultOperator={draft.operator}
                problems={errors.values}
                showErrors={touched.second}
                listError={pairListError}
                onBlurValue={() => setTouched((x) => ({ ...x, second: true }))}
              />
              {secondKey === 'path' && <p className="text-xs text-muted">{t('scr.gov-filter-rules.drawer.pathHint', { count: n(pathTypes), total: n(WIZ_QUERY_TYPES.length) })}</p>}
            </div>
          )}
        </section>

        {!live && <PreviewCard preview={preview} pending={[errors.pattern, errors.second, ...errors.values].some((p) => p !== null && p !== 'empty') ? 'invalid' : 'empty'} />}

        <section className="flex flex-col gap-4" aria-label={t('scr.gov-filter-rules.drawer.optionsSection')}>
          <Switch label={t('scr.gov-filter-rules.drawer.active')} description={t('scr.gov-filter-rules.drawer.activeHint')} checked={draft.active} onCheckedChange={(v) => patch({ active: v })} />
        </section>
      </form>
    </Drawer>
  );
}

function PreviewCard({ preview, pending }: { preview: ReturnType<typeof previewRule> | null; pending: 'empty' | 'invalid' }) {
  const { t, n } = useI18n();
  return (
    <section aria-live="polite" aria-label={t('scr.gov-filter-rules.preview.title')} className="rounded-lg border border-hairline bg-sunken p-4">
      <h3 className="flex items-center gap-2 text-md font-semibold text-heading">
        <GIcon name="eye" size={16} className="text-muted" />
        {t('scr.gov-filter-rules.preview.title')}
      </h3>
      {preview ? (
        <div className="mt-2 flex flex-col gap-2">
          <p className="text-md text-ink" data-testid="rule-preview">
            {t('scr.gov-filter-rules.preview.result', { count: n(preview.matched.length), total: n(preview.total) })}
          </p>
          {preview.matched.length > 0 && (
            <p className="flex flex-wrap items-center gap-1.5">
              {preview.matched.slice(0, 5).map((f) => (
                <IdPill key={f.id}>{f.id}</IdPill>
              ))}
              {preview.matched.length > 5 && <span className="text-sm text-muted">{t('scr.gov-filter-rules.preview.more', { count: n(preview.matched.length - 5) })}</span>}
            </p>
          )}
          <p className="text-xs text-muted">{t('scr.gov-filter-rules.preview.note')}</p>
        </div>
      ) : (
        <p className="mt-1.5 text-sm text-muted">{pending === 'invalid' ? t('scr.gov-filter-rules.preview.invalid') : t('scr.gov-filter-rules.preview.empty')}</p>
      )}
    </section>
  );
}
