import { useMemo, useState } from 'react';
import { useDataMode } from '../../../api/dataMode';
import { messageKeyOf } from '../../../api/errorMessages';
import { duplicateRuleId, ruleFieldErrors, useFilterRules, type RuleFieldErrors } from '../../../data';
import { useI18n, type MessageKey } from '../../../i18n';
import { MEMORY_LIMITS } from '../../../lib/memoryKinds';
import { Banner } from '../../../kit/data';
import { Button, Field, Input, RadioGroup, Select, Textarea } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import { Dialog, toast } from '../../../kit/overlays';
import { FILTER_RULES, RULE_OPERATORS, RULE_TYPES, type ExceptionKind, type FilterRule, type RuleOperator, type RuleType, type RuleValue } from '../../../mocks';
import { useHrefFor } from '../../../app/hrefFor';
import { useAiImprove } from './useAiImprove';
import { KIND_LABEL, type WorkFinding } from './model';
import { RuleValuesEditor } from '../../governance/_parts/RuleValuesEditor';
import { hasErrors, validateDraft } from '../../governance/_parts/rules';
import { ruleSecondValues, type RuleSecondKey } from './ruleValues';

/* ------------------------------------------------------------------ dismiss reason */
const KIND_TITLE: Record<ExceptionKind, MessageKey> = {
  exclude: 'scr.report-findings.reason.title.exclude',
  acknowledge: 'scr.report-findings.reason.title.acknowledge',
  temporary: 'scr.report-findings.reason.title.temporary',
};
const KIND_EXPLAIN: Record<ExceptionKind, MessageKey> = {
  exclude: 'scr.report-findings.reason.explain.exclude',
  acknowledge: 'scr.report-findings.reason.explain.acknowledge',
  temporary: 'scr.report-findings.reason.explain.temporary',
};

export interface ReasonDialogProps {
  kind: ExceptionKind;
  /** Titles of the findings being dismissed (one for the detail pane, several for the bulk bar). */
  count: number;
  subject?: string;
  initialReason?: string;
  /** May return a promise (a temporary exception is a memory transaction): the buttons stay disabled until it settles. */
  onConfirm: (reason: string) => void | Promise<void>;
  onCancel: () => void;
}

/**
 * Dialog of the three dismiss kinds. The reason is a HINT, never a blocker (legacy: "לא הוזנה סיבה", decision 1b); a
 * TEMPORARY exception has no reason at all (findings.js 4288), so for it the dialog only explains the carry-forward.
 */
export function ReasonDialog({ kind, count, subject, initialReason = '', onConfirm, onCancel }: ReasonDialogProps) {
  const { t, tp } = useI18n();
  const [reason, setReason] = useState(initialReason);
  const ai = useAiImprove(reason, setReason, { kind: 'reason' });
  const needsReason = kind !== 'temporary';
  const [busy, setBusy] = useState(false);
  const submit = () => {
    if (busy) return;
    const out = onConfirm(needsReason ? reason.trim() : '');
    if (out instanceof Promise) {
      setBusy(true);
      // The parent closes the dialog when it is done; a rejection must not leave it stuck.
      void out.finally(() => setBusy(false));
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onCancel()}
      title={t(KIND_TITLE[kind])}
      description={subject ? undefined : tp('scr.report-findings.reason.forCount', count)}
      footer={
        <>
          <Button variant="primary" onClick={submit} disabled={busy}>
            {t(KIND_LABEL[kind])}
          </Button>
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        {subject && (
          <p dir="auto" className="rounded-md bg-sunken px-3 py-2 text-md text-ink">
            {subject}
          </p>
        )}
        <p className="text-md text-ink">{t(KIND_EXPLAIN[kind])}</p>
        {kind === 'temporary' && (
          <Banner tone="info" title={t('scr.report-findings.reason.carry.title')}>
            {t('scr.report-findings.reason.carry.body')}
          </Banner>
        )}
        {needsReason && (
          <>
            <Field label={t('scr.report-findings.reason.label')} hint={t('scr.report-findings.reason.hint')}>
              <Textarea
                rows={4}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={MEMORY_LIMITS.reasonMax}
                showCounter
                actions={ai.button}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submit();
                }}
              />
            </Field>
            {ai.panel}
          </>
        )}
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ add filter rule */
const RULE_TYPE_LABEL: Record<RuleType, MessageKey> = {
  title: 'scr.report-findings.rule.type.title',
  category: 'scr.report-findings.rule.type.category',
  'title+path': 'scr.report-findings.rule.type.titlePath',
  'title+resource': 'scr.report-findings.rule.type.titleResource',
  'title+namespace': 'scr.report-findings.rule.type.titleNamespace',
};
const OPERATOR_LABEL: Record<RuleOperator, MessageKey> = {
  startsWith: 'scr.report-findings.rule.op.startsWith',
  contains: 'scr.report-findings.rule.op.contains',
  regex: 'scr.report-findings.rule.op.regex',
};

const SECOND_KEY: Partial<Record<RuleType, RuleSecondKey>> = { 'title+path': 'path', 'title+resource': 'resource', 'title+namespace': 'namespace' };
/** The values behind a radio option: the first one and how many more there are. */
const summary = (list: readonly string[]): string => (list.length > 1 ? `${list[0]} (+${list.length - 1})` : (list[0] ?? ''));

export interface FilterRuleDialogProps {
  finding: WorkFinding;
  all: readonly WorkFinding[];
  onCreate: (rule: Pick<FilterRule, 'type' | 'operator' | 'pattern'> & { path?: string; resource?: string; namespace?: string; seconds?: RuleValue[] }) => void;
  onCancel: () => void;
}

/**
 * "Add filter rule" shortcut: prefilled from the finding, warns about an existing equal rule, previews how many findings match.
 * MOCK: `onCreate` is called at once. LIVE: the rule is created through `useFilterRules().actions.create` (the server validates it:
 * a 409 duplicate or a 400 shows under the fields and the dialog stays open) and `onCreate` is called only after it exists.
 */
export function FilterRuleDialog({ finding, all, onCreate, onCancel }: FilterRuleDialogProps) {
  const { t, n } = useI18n();
  const hrefFor = useHrefFor();
  const live = useDataMode() === 'live';
  const rules = useFilterRules();
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<RuleFieldErrors>({});
  const [serverDuplicate, setServerDuplicate] = useState<string | null>(null);
  const values = useMemo<Record<RuleSecondKey, string[]>>(
    () => ({ path: ruleSecondValues(finding, 'path'), resource: ruleSecondValues(finding, 'resource'), namespace: ruleSecondValues(finding, 'namespace') }),
    [finding],
  );
  const [type, setType] = useState<RuleType>('title');
  const [operator, setOperator] = useState<RuleOperator>('startsWith');
  const [pattern, setPattern] = useState(finding.title);
  // Pair rules: every second value with its OWN method; a finding matches when the title matches and ANY value matches.
  const [seconds, setSeconds] = useState<RuleValue[]>([]);
  const secondKey = SECOND_KEY[type];
  const clearErrors = () => {
    setFieldErrors({});
    setServerDuplicate(null);
  };

  const choose = (next: RuleType) => {
    setFieldErrors({});
    setServerDuplicate(null);
    setType(next);
    setPattern(next === 'category' ? finding.category : finding.title);
    const key = SECOND_KEY[next];
    setSeconds(key ? [{ operator, value: values[key][0] ?? '' }] : []);
  };
  const usable: Record<RuleType, boolean> = { title: true, category: true, 'title+path': values.path.length > 0, 'title+resource': values.resource.length > 0, 'title+namespace': values.namespace.length > 0 };

  const liveRules = rules.data;
  const duplicate = useMemo(() => {
    const known: ReadonlyArray<{ id: string; type: string; pattern: string }> = live ? (liveRules ?? []) : FILTER_RULES;
    return known.find((r) => r.type === type && r.pattern.trim().toLowerCase() === pattern.trim().toLowerCase());
  }, [live, liveRules, type, pattern]);
  const matches = useMemo(() => {
    const p = pattern.trim().toLowerCase();
    if (!p) return 0;
    if (type === 'category') return all.filter((f) => f.category.toLowerCase() === p).length;
    // An invalid regex matches nothing (the server skips such a rule at scan time).
    const test = (op: RuleOperator, value: string, want: string): boolean => {
      const w = want.trim();
      if (!w) return false;
      if (op === 'regex') {
        try {
          return new RegExp(w, 'i').test(value);
        } catch {
          return false;
        }
      }
      return op === 'startsWith' ? value.toLowerCase().startsWith(w.toLowerCase()) : value.toLowerCase().includes(w.toLowerCase());
    };
    return all.filter((f) => {
      if (!test(operator, f.title, pattern)) return false;
      if (!secondKey) return true;
      // A pair rule needs a second value too; a finding without any value never matches.
      const own = ruleSecondValues(f, secondKey);
      return seconds.some((s) => own.some((v) => test(s.operator, v, s.value)));
    }).length;
  }, [all, operator, pattern, type, secondKey, seconds]);

  // The shared draft check (per-value regex safety, 20 values, 4000 characters); an EMPTY value only disables the button, it is not shown as an error.
  const draftErrors = useMemo(() => validateDraft({ type, operator, pattern, seconds, active: true }), [type, operator, pattern, seconds]);
  const valueProblems = draftErrors.values.map((p) => (p === 'empty' ? null : p));
  const secondsInvalid = !!secondKey && (seconds.length === 0 || hasErrors({ pattern: null, second: draftErrors.second, values: draftErrors.values }));

  const submit = async () => {
    const trimmed = seconds.map((s) => ({ operator: s.operator, value: s.value.trim() }));
    const first = trimmed[0]?.value ?? '';
    // `path | resource | namespace` is the first value; `seconds` only when it is more than one value or one on another method than the rule's (legacy shape otherwise).
    const extended = trimmed.length !== 1 || trimmed[0]?.operator !== operator;
    const rule = {
      type,
      operator,
      pattern: pattern.trim(),
      ...(type === 'title+path' ? { path: first } : {}),
      ...(type === 'title+resource' ? { resource: first } : {}),
      ...(type === 'title+namespace' ? { namespace: first } : {}),
      ...(secondKey && extended ? { seconds: trimmed } : {}),
    };
    if (!live) {
      onCreate(rule);
      return;
    }
    setBusy(true);
    setFieldErrors({});
    setServerDuplicate(null);
    try {
      await rules.actions.create({ type, operator, pattern: pattern.trim(), seconds: trimmed, active: true });
    } catch (e) {
      const dup = duplicateRuleId(e);
      if (dup) setServerDuplicate(dup);
      else {
        const fields = ruleFieldErrors(e, type !== 'title' && type !== 'category');
        if (fields) setFieldErrors(fields);
        else toast.error(t(messageKeyOf(e)));
      }
      setBusy(false);
      return;
    }
    setBusy(false);
    onCreate(rule);
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onCancel()}
      title={t('scr.report-findings.rule.title')}
      description={t('scr.report-findings.rule.description')}
      size="lg"
      footer={
        <>
          <Button variant="primary" disabled={!pattern.trim() || secondsInvalid || busy} onClick={() => void submit()}>
            {t('scr.report-findings.rule.create')}
          </Button>
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <AppLink to={hrefFor('gov-filter-rules')} className="ms-auto inline-flex items-center gap-1 text-sm font-medium text-accent underline underline-offset-2">
            {t('scr.report-findings.rule.manage')}
            <Icon name="external-link" width={14} height={14} />
          </AppLink>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium text-heading">{t('scr.report-findings.rule.typeLabel')}</legend>
          <RadioGroup
            aria-label={t('scr.report-findings.rule.typeLabel')}
            value={type}
            onValueChange={(v) => choose(v as RuleType)}
            options={RULE_TYPES.map((r) => ({
              value: r,
              label: t(RULE_TYPE_LABEL[r]),
              disabled: !usable[r],
              description:
                r === 'category' ? <bdi dir="ltr" className="font-mono">{finding.category}</bdi> : r === 'title' ? undefined : usable[r] ? <bdi dir="ltr" className="font-mono break-all">{summary(values[SECOND_KEY[r] as RuleSecondKey])}</bdi> : t('scr.report-findings.rule.unavailable'),
            }))}
          />
        </fieldset>
        <div className="grid grid-cols-[minmax(0,1fr)_180px] gap-3">
          <Field label={t('scr.report-findings.rule.pattern')} {...(fieldErrors.pattern ? { error: t(fieldErrors.pattern) } : {})}>
            <Input
              value={pattern}
              onChange={(e) => {
                setPattern(e.target.value);
                setFieldErrors({});
                setServerDuplicate(null);
              }}
              dir="auto"
            />
          </Field>
          <Field label={t('scr.report-findings.rule.operator')}>
            <Select value={operator} onValueChange={(v) => setOperator(v as RuleOperator)} disabled={type === 'category' || busy} options={RULE_OPERATORS.map((o) => ({ value: o, label: t(OPERATOR_LABEL[o]) }))} />
          </Field>
        </div>
        {secondKey && (
          <RuleValuesEditor
            kind={secondKey}
            values={seconds}
            onChange={(next) => {
              setSeconds(next);
              clearErrors();
            }}
            defaultOperator={operator}
            problems={valueProblems}
            showErrors
            listError={fieldErrors.second ? t(fieldErrors.second) : draftErrors.second === 'pairTooLong' || draftErrors.second === 'tooManyValues' ? t(`scr.gov-filter-rules.err.${draftErrors.second}` as MessageKey) : undefined}
            suggestions={values[secondKey]}
            disabled={busy}
            testId="rule-second"
          />
        )}
        <p data-testid="rule-matches" className="text-md text-ink">
          {t('scr.report-findings.rule.matches', { count: n(matches) })}
        </p>
        {(serverDuplicate ?? duplicate?.id) && (
          <Banner tone="warning" title={t('scr.report-findings.rule.duplicate')}>
            {t(live ? 'scr.report-live-d.rule.duplicateBody' : 'scr.report-findings.rule.duplicateBody', { id: serverDuplicate ?? duplicate?.id ?? '' })}
          </Banner>
        )}
        {(fieldErrors.type ?? fieldErrors.operator ?? fieldErrors.second) && (
          <p role="alert" className="text-sm text-danger">
            {t((fieldErrors.type ?? fieldErrors.operator ?? fieldErrors.second) as MessageKey)}
          </p>
        )}
      </div>
    </Dialog>
  );
}
