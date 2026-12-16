import { useI18n, type MessageKey } from '../../../i18n';
import { Button, IconButton, Input, Select } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { MAX_RULE_VALUES, RULE_OPERATORS, type RuleOperator, type RuleValue } from '../../../mocks';
import type { FieldProblem, SecondKey } from './rules';

export interface RuleValuesEditorProps {
  /** Which kind of value this list holds: names the group and the placeholders. */
  kind: SecondKey;
  values: readonly RuleValue[];
  onChange: (next: RuleValue[]) => void;
  /** The method a NEW row starts with (the rule's own method). */
  defaultOperator: RuleOperator;
  /** One problem per value (index-aligned with `values`); shown only when `showErrors`. */
  problems: readonly FieldProblem[];
  /** A problem of the list as a whole (none, too many, too long) and the server's verdict, already translated. */
  listError?: string | undefined;
  showErrors: boolean;
  /** The finding's own values, offered as one-click additions (the "create a rule from this finding" dialog). */
  suggestions?: readonly string[];
  onBlurValue?: () => void;
  disabled?: boolean;
  /** Test id prefix (`<prefix>-0`, `<prefix>-method-0`, `<prefix>-add`). */
  testId?: string;
}

const PLACEHOLDERS: Record<SecondKey, Record<'plain' | 'regex', string>> = {
  path: { plain: '/var/lib/kubelet/pki/', regex: '\\.pem$' },
  resource: { plain: 'bastion-', regex: '^bastion-\\d+$' },
  namespace: { plain: 'kube-', regex: '^(kube-system|default)$' },
};

/**
 * The second values of a "title + path / resource / namespace" rule: a list of rows, each with its OWN method (starts with / contains / regex) and its text. A finding
 * matches the rule when its title matches AND any one of these values matches. Shared by the Governance drawer and the "create a rule from this finding" dialog.
 */
export function RuleValuesEditor({ kind, values, onChange, defaultOperator, problems, listError, showErrors, suggestions = [], onBlurValue, disabled = false, testId = 'rule-value' }: RuleValuesEditorProps) {
  const { t, n } = useI18n();
  const label = t(`scr.gov-filter-rules.short.${kind}` as MessageKey);
  const patch = (index: number, change: Partial<RuleValue>) => onChange(values.map((v, i) => (i === index ? { ...v, ...change } : v)));
  const full = values.length >= MAX_RULE_VALUES;
  const used = new Set(values.map((v) => v.value.trim().toLowerCase()));
  const unused = suggestions.filter((s) => !used.has(s.trim().toLowerCase()));
  /** A suggestion fills the first EMPTY row, else becomes a new row. */
  const addSuggestion = (value: string) => {
    const empty = values.findIndex((v) => !v.value.trim());
    if (empty >= 0) patch(empty, { value });
    else if (!full) onChange([...values, { operator: defaultOperator, value }]);
  };

  return (
    <fieldset className="flex min-w-0 flex-col gap-2" data-testid={`${testId}s`}>
      <legend className="mb-1 text-sm font-medium text-heading">
        {t(`scr.gov-filter-rules.values.group.${kind}` as MessageKey)}
        <span className="ms-1 text-danger" aria-hidden="true">
          *
        </span>
      </legend>
      <p className="text-sm text-muted">{t('scr.gov-filter-rules.values.hint')}</p>
      <ul className="flex flex-col gap-2">
        {values.map((v, i) => {
          const problem = showErrors ? problems[i] : null;
          const rx = v.operator === 'regex';
          return (
            <li key={i} className="flex flex-col gap-1">
              <div className="flex items-start gap-2">
                <div className="w-40 shrink-0">
                  <Select
                    aria-label={t('scr.gov-filter-rules.values.method', { n: n(i + 1) })}
                    value={v.operator}
                    disabled={disabled}
                    onValueChange={(op) => patch(i, { operator: op as RuleOperator })}
                    options={RULE_OPERATORS.map((o) => ({ value: o, label: t(`scr.gov-filter-rules.op.${o}` as MessageKey) }))}
                  />
                </div>
                <Input
                  wrapperClassName="min-w-0 flex-1"
                  className="font-mono text-start"
                  dir="ltr"
                  spellCheck={false}
                  autoComplete="off"
                  autoCapitalize="off"
                  aria-label={t('scr.gov-filter-rules.values.valueLabel', { field: label, n: n(i + 1) })}
                  data-testid={`${testId}-${i}`}
                  placeholder={PLACEHOLDERS[kind][rx ? 'regex' : 'plain']}
                  value={v.value}
                  invalid={!!problem}
                  disabled={disabled}
                  maxLength={500}
                  onChange={(e) => patch(i, { value: e.target.value })}
                  onBlur={onBlurValue}
                />
                <IconButton aria-label={t('scr.gov-filter-rules.values.remove', { n: n(i + 1) })} disabled={disabled || values.length <= 1} onClick={() => onChange(values.filter((_, j) => j !== i))}>
                  <Icon name="x" width={16} height={16} />
                </IconButton>
              </div>
              {problem && (
                <p role="alert" className="text-sm text-danger">
                  {t(`scr.gov-filter-rules.err.${problem}` as MessageKey)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {listError && (
        <p role="alert" className="text-sm text-danger" data-testid={`${testId}s-error`}>
          {listError}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" disabled={disabled || full} iconStart={<Icon name="plus" width={14} height={14} />} data-testid={`${testId}-add`} onClick={() => onChange([...values, { operator: defaultOperator, value: '' }])}>
          {t('scr.gov-filter-rules.values.add')}
        </Button>
        <span className="text-xs text-muted">{t('scr.gov-filter-rules.values.count', { count: n(values.length), max: n(MAX_RULE_VALUES) })}</span>
      </div>
      {unused.length > 0 && (
        <div className="flex flex-col gap-1.5" data-testid={`${testId}-suggestions`}>
          <span className="text-xs text-muted">{t('scr.gov-filter-rules.values.fromFinding')}</span>
          <ul className="flex flex-wrap gap-1.5">
            {unused.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  disabled={disabled || (full && !values.some((v) => !v.value.trim()))}
                  onClick={() => addSuggestion(s)}
                  dir="ltr"
                  className="max-w-full truncate rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-xs text-ink hover:bg-hover disabled:opacity-50"
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </fieldset>
  );
}
