import { useMemo, useRef, useState } from 'react';
import { useI18n, type MessageKey } from '../../../i18n';
import { Banner, IdPill } from '../../../kit/data';
import { Button, Field, Input, SegmentedControl, Select, Switch, Textarea } from '../../../kit/forms';
import { Drawer, confirm } from '../../../kit/overlays';
import { FINDINGS, PRODUCTS, RULE_OPERATORS, RULE_TYPES, WIZ_QUERY_TYPES, type FilterRule, type RuleOperator, type RuleType } from '../../../mocks';
import { GIcon } from './common/GIcon';
import { Mono } from './common/bits';
import { EMPTY_DRAFT, draftOf, findDuplicate, hasErrors, isPair, previewRule, secondKeyOf, validateDraft, type DraftErrors, type RuleDraft } from './rules';

export interface RuleDrawerProps {
  open: boolean;
  /** Incremented by the parent on every opening: the form restarts from `rule`. */
  session: number;
  onOpenChange: (open: boolean) => void;
  /** The rule being edited, or null for a new rule. */
  rule: FilterRule | null;
  rules: readonly FilterRule[];
  onSave: (draft: RuleDraft, editingId: string | null) => void;
  /** Duplicate flow: enable the existing disabled rule instead of creating a second one. */
  onEnableExisting: (id: string) => void;
}

const SAVE_MS = 350;

export function RuleDrawer({ open, session, onOpenChange, rule, rules, onSave, onEnableExisting }: RuleDrawerProps) {
  const { t, n } = useI18n();
  const initial = useMemo<RuleDraft>(() => (rule ? draftOf(rule) : EMPTY_DRAFT), [rule]);
  const [draft, setDraft] = useState<RuleDraft>(initial);
  const [seen, setSeen] = useState(session);
  const [touched, setTouched] = useState({ pattern: false, second: false });
  const [conflict, setConflict] = useState<FilterRule | null>(null);
  const [saving, setSaving] = useState(false);
  const patternRef = useRef<HTMLInputElement>(null);
  const secondRef = useRef<HTMLInputElement>(null);

  if (seen !== session) {
    setSeen(session);
    setDraft(initial);
    setTouched({ pattern: false, second: false });
    setConflict(null);
    setSaving(false);
  }

  const errors = validateDraft(draft);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const pair = isPair(draft.type);
  const secondKey = secondKeyOf(draft.type);
  const pathTypes = WIZ_QUERY_TYPES.filter((q) => q.supportsPath).length;

  const patch = (p: Partial<RuleDraft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setConflict(null);
  };

  const requestClose = async (next: boolean) => {
    if (next || !dirty || saving) return onOpenChange(next);
    const discard = await confirm({ title: t('scr.ga.unsaved.title'), message: t('scr.ga.unsaved.body'), danger: true, confirmLabel: t('scr.ga.unsaved.confirm'), cancelLabel: t('scr.ga.unsaved.keep') });
    if (discard) onOpenChange(false);
  };

  const submit = () => {
    setTouched({ pattern: true, second: true });
    if (hasErrors(errors)) {
      (errors.pattern ? patternRef : secondRef).current?.focus();
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      setSaving(false);
      const dup = findDuplicate(rules, draft, rule?.id);
      if (dup) {
        setConflict(dup); // the server's 409
        return;
      }
      onSave(draft, rule?.id ?? null);
    }, SAVE_MS);
  };

  const errText = (problem: DraftErrors['pattern'], shown: boolean) => (problem && shown ? t(`scr.gov-filter-rules.err.${problem}` as MessageKey) : undefined);
  const patternLabel = draft.type === 'category' ? t('scr.gov-filter-rules.field.category') : t('scr.gov-filter-rules.field.title');
  const secondLabel = secondKey ? t(`scr.gov-filter-rules.field.${secondKey}` as MessageKey) : '';
  const placeholderFor = (op: RuleOperator, kind: 'title' | 'category' | 'path' | 'resource' | 'namespace') => {
    if (op === 'regex') return kind === 'namespace' ? '^(kube-system|default)$' : kind === 'category' ? '^(CSPM|KSPM)$' : '^Default network (exists|found)$';
    return { title: 'Default network exists', category: 'EOLM', path: 'docs/', resource: 'bastion-', namespace: 'kube-' }[kind];
  };

  const preview = useMemo(() => (hasErrors(errors) || !draft.pattern.trim() || (pair && !draft.second.trim()) ? null : previewRule(draft, FINDINGS)), [draft, errors, pair]);

  return (
    <Drawer
      open={open}
      onOpenChange={(o) => void requestClose(o)}
      size="lg"
      title={rule ? t('scr.gov-filter-rules.drawer.editTitle') : t('scr.gov-filter-rules.drawer.newTitle')}
      description={t('scr.gov-filter-rules.drawer.description')}
      footer={
        <>
          <Button variant="primary" loading={saving} onClick={submit}>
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
          submit();
        }}
      >
        {conflict && (
          <Banner
            tone="warning"
            title={t('scr.gov-filter-rules.dup.title')}
            action={
              conflict.active ? undefined : (
                <Button size="sm" variant="secondary" onClick={() => onEnableExisting(conflict.id)}>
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
          <Field label={t('scr.gov-filter-rules.drawer.type')} hint={t(`scr.gov-filter-rules.typeHint.${draft.type}` as MessageKey)}>
            <Select
              value={draft.type}
              onValueChange={(v) => patch({ type: v as RuleType })}
              options={RULE_TYPES.map((v) => ({ value: v, label: t(`scr.gov-filter-rules.type.${v}` as MessageKey) }))}
            />
          </Field>

          <Field label={t('scr.gov-filter-rules.drawer.operator')} hint={t(`scr.gov-filter-rules.opHint.${draft.operator}` as MessageKey)}>
            <SegmentedControl
              aria-label={t('scr.gov-filter-rules.drawer.operator')}
              value={draft.operator}
              onValueChange={(v) => patch({ operator: v as RuleOperator })}
              options={RULE_OPERATORS.map((v) => ({ value: v, label: t(`scr.gov-filter-rules.op.${v}` as MessageKey) }))}
              fullWidth
            />
          </Field>

          <Field label={patternLabel} required error={errText(errors.pattern, touched.pattern)} hint={draft.operator === 'regex' ? t('scr.gov-filter-rules.drawer.regexHint') : undefined}>
            <Input
              ref={patternRef}
              dir="ltr"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              className="font-mono text-start"
              placeholder={placeholderFor(draft.operator, draft.type === 'category' ? 'category' : 'title')}
              value={draft.pattern}
              onChange={(e) => patch({ pattern: e.target.value })}
              onBlur={() => setTouched((x) => ({ ...x, pattern: true }))}
            />
          </Field>

          {pair && secondKey && (
            <Field
              label={secondLabel}
              required
              error={errText(errors.second, touched.second)}
              hint={secondKey === 'path' ? t('scr.gov-filter-rules.drawer.pathHint', { count: n(pathTypes), total: n(WIZ_QUERY_TYPES.length) }) : t('scr.gov-filter-rules.drawer.pairHint')}
            >
              <Input
                ref={secondRef}
                dir="ltr"
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="off"
                className="font-mono text-start"
                placeholder={placeholderFor(draft.operator, secondKey)}
                value={draft.second}
                onChange={(e) => patch({ second: e.target.value })}
                onBlur={() => setTouched((x) => ({ ...x, second: true }))}
              />
            </Field>
          )}
        </section>

        <PreviewCard preview={preview} pending={(errors.pattern && errors.pattern !== 'empty') || (errors.second && errors.second !== 'empty') ? 'invalid' : 'empty'} />

        <section className="flex flex-col gap-4" aria-label={t('scr.gov-filter-rules.drawer.optionsSection')}>
          <Field label={t('scr.gov-filter-rules.drawer.scope')}>
            <Select
              value={draft.scope ?? 'all'}
              onValueChange={(v) => patch({ scope: v === 'all' ? null : v })}
              options={[{ value: 'all', label: t('scr.gov-filter-rules.scope.all') }, ...PRODUCTS.map((p) => ({ value: p.id, label: p.name }))]}
            />
          </Field>
          <Field label={t('scr.gov-filter-rules.drawer.note')} showOptional>
            <Textarea rows={2} maxLength={200} value={draft.note} onChange={(e) => patch({ note: e.target.value })} />
          </Field>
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
