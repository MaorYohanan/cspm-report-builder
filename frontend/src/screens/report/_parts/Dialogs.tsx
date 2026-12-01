import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n, type MessageKey } from '../../../i18n';
import { Badge, Banner, EmptyState, IdPill, SeverityBadge } from '../../../kit/data';
import { Button, Field, Input, RadioGroup, Select, Textarea } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import { Dialog } from '../../../kit/overlays';
import { FILTER_RULES, RULE_OPERATORS, RULE_TYPES, type ExceptionKind, type FilterRule, type RuleOperator, type RuleType } from '../../../mocks';
import { useAiImprove } from './useAiImprove';
import type { DuplicatePair } from '../../../mocks/ext-report-core';
import { KIND_LABEL, type WorkFinding } from './model';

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
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

/** Reason dialog of the three dismiss kinds: explains the effect, asks for a reason (AI can improve the wording). */
export function ReasonDialog({ kind, count, subject, initialReason = '', onConfirm, onCancel }: ReasonDialogProps) {
  const { t, tp } = useI18n();
  const [reason, setReason] = useState(initialReason);
  const [touched, setTouched] = useState(false);
  const ai = useAiImprove(reason, setReason, { kind: 'reason' });
  const invalid = reason.trim().length < 3;
  const submit = () => {
    setTouched(true);
    if (!invalid) onConfirm(reason.trim());
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onCancel()}
      title={t(KIND_TITLE[kind])}
      description={subject ? undefined : tp('scr.report-findings.reason.forCount', count)}
      footer={
        <>
          <Button variant="primary" onClick={submit}>
            {t(KIND_LABEL[kind])}
          </Button>
          <Button variant="secondary" onClick={onCancel}>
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
        <Field label={t('scr.report-findings.reason.label')} hint={t('scr.report-findings.reason.hint')} required error={touched && invalid ? t('scr.report-findings.reason.required') : undefined}>
          <Textarea
            rows={4}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={400}
            showCounter
            actions={ai.button}
            invalid={touched && invalid}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submit();
            }}
          />
        </Field>
        {ai.panel}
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

const techValue = (f: WorkFinding, ...labels: string[]): string => f.technical.find((l) => labels.includes(l.label))?.value ?? '';

export interface FilterRuleDialogProps {
  finding: WorkFinding;
  all: readonly WorkFinding[];
  onCreate: (rule: Pick<FilterRule, 'type' | 'operator' | 'pattern'> & { path?: string; resource?: string; namespace?: string }) => void;
  onCancel: () => void;
}

/** "Add filter rule" shortcut: prefilled from the finding, warns about an existing equal rule, previews how many findings match. */
export function FilterRuleDialog({ finding, all, onCreate, onCancel }: FilterRuleDialogProps) {
  const { t, n } = useI18n();
  const path = techValue(finding, 'Path');
  const namespace = techValue(finding, 'Namespace');
  const resource = finding.technical.find((l) => l.label !== 'Reference' && l.label !== 'Path' && l.label !== 'Namespace')?.value ?? '';
  const [type, setType] = useState<RuleType>('title');
  const [operator, setOperator] = useState<RuleOperator>('startsWith');
  const [pattern, setPattern] = useState(finding.title);

  const choose = (next: RuleType) => {
    setType(next);
    setPattern(next === 'category' ? finding.category : finding.title);
  };
  const usable: Record<RuleType, boolean> = { title: true, category: true, 'title+path': !!path, 'title+resource': !!resource, 'title+namespace': !!namespace };
  const hasExtra = type === 'title+path' ? path : type === 'title+resource' ? resource : type === 'title+namespace' ? namespace : '';

  const duplicate = useMemo(() => FILTER_RULES.find((r) => r.type === type && r.pattern.trim().toLowerCase() === pattern.trim().toLowerCase()), [type, pattern]);
  const matches = useMemo(() => {
    const p = pattern.trim().toLowerCase();
    if (!p) return 0;
    if (type === 'category') return all.filter((f) => f.category.toLowerCase() === p).length;
    let re: RegExp | null = null;
    if (operator === 'regex') {
      try {
        re = new RegExp(pattern, 'i');
      } catch {
        return 0;
      }
    }
    return all.filter((f) => {
      const title = f.title.toLowerCase();
      return operator === 'startsWith' ? title.startsWith(p) : operator === 'contains' ? title.includes(p) : (re?.test(f.title) ?? false);
    }).length;
  }, [all, operator, pattern, type]);

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onCancel()}
      title={t('scr.report-findings.rule.title')}
      description={t('scr.report-findings.rule.description')}
      size="lg"
      footer={
        <>
          <Button
            variant="primary"
            disabled={!pattern.trim()}
            onClick={() => onCreate({ type, operator, pattern: pattern.trim(), ...(type === 'title+path' ? { path } : {}), ...(type === 'title+resource' ? { resource } : {}), ...(type === 'title+namespace' ? { namespace } : {}) })}
          >
            {t('scr.report-findings.rule.create')}
          </Button>
          <Button variant="secondary" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <AppLink to="/mock/governance/filter-rules" className="ms-auto inline-flex items-center gap-1 text-sm font-medium text-accent underline underline-offset-2">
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
                r === 'category' ? <bdi dir="ltr" className="font-mono">{finding.category}</bdi> : r === 'title' ? undefined : usable[r] ? <bdi dir="ltr" className="font-mono break-all">{r === 'title+path' ? path : r === 'title+resource' ? resource : namespace}</bdi> : t('scr.report-findings.rule.unavailable'),
            }))}
          />
        </fieldset>
        <div className="grid grid-cols-[minmax(0,1fr)_180px] gap-3">
          <Field label={t('scr.report-findings.rule.pattern')}>
            <Input value={pattern} onChange={(e) => setPattern(e.target.value)} dir="auto" />
          </Field>
          <Field label={t('scr.report-findings.rule.operator')}>
            <Select value={operator} onValueChange={(v) => setOperator(v as RuleOperator)} disabled={type === 'category'} options={RULE_OPERATORS.map((o) => ({ value: o, label: t(OPERATOR_LABEL[o]) }))} />
          </Field>
        </div>
        {hasExtra && (
          <p className="text-sm text-muted">
            {t('scr.report-findings.rule.alsoMatches')} <bdi dir="ltr" className="font-mono break-all text-ink">{hasExtra}</bdi>
          </p>
        )}
        <p data-testid="rule-matches" className="text-md text-ink">
          {t('scr.report-findings.rule.matches', { count: n(matches) })}
        </p>
        {duplicate && (
          <Banner tone="warning" title={t('scr.report-findings.rule.duplicate')}>
            {t('scr.report-findings.rule.duplicateBody', { id: duplicate.id })}
          </Banner>
        )}
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ duplicates */
export interface DuplicatesDialogProps {
  pairs: readonly DuplicatePair[];
  findings: readonly WorkFinding[];
  onKeep: (keepId: string, dropId: string) => void;
  onClose: () => void;
}

/** Side-by-side comparison of suspected duplicates: similarity badge, differing rows highlighted, Keep A / Keep B / Skip. */
export function DuplicatesDialog({ pairs, findings, onKeep, onClose }: DuplicatesDialogProps) {
  const { t, n } = useI18n();
  const [index, setIndex] = useState(0);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const byId = useMemo(() => new Map(findings.map((f) => [f.id, f])), [findings]);
  const live = pairs.filter((p) => byId.has(p.a) && byId.has(p.b) && !skipped.has(`${p.a}|${p.b}`));
  const total = pairs.length;
  const pair = live[Math.min(index, live.length - 1)];
  const a = pair ? byId.get(pair.a) : undefined;
  const b = pair ? byId.get(pair.b) : undefined;
  const firstRef = useRef<HTMLButtonElement>(null);

  const rows: Array<{ key: string; label: string; value: (f: WorkFinding) => string; node?: (f: WorkFinding) => ReactNode }> = [
    { key: 'title', label: t('scr.report-findings.dup.title'), value: (f) => f.title },
    { key: 'severity', label: t('findings.col.severity'), value: (f) => f.severity, node: (f) => <SeverityBadge severity={f.severity} /> },
    { key: 'category', label: t('scr.report-findings.dup.category'), value: (f) => f.category },
    { key: 'owner', label: t('findings.col.owner'), value: (f) => f.owner },
    { key: 'priority', label: t('scr.report-findings.col.priority'), value: (f) => f.priority },
    { key: 'resources', label: t('scr.report-findings.dup.resources'), value: (f) => String(f.resourceCount), node: (f) => n(f.resourceCount) },
    { key: 'description', label: t('findings.detail.description'), value: (f) => f.description },
  ];

  const next = () => setIndex((i) => Math.max(0, Math.min(i, live.length - 2)));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t('scr.report-findings.dup.dialogTitle')} description={t('scr.report-findings.dup.dialogHint')} size="lg" initialFocusRef={firstRef}>
      {!a || !b || !pair ? (
        <EmptyState icon="check-circle" title={t('scr.report-findings.dup.none')} hint={t('scr.report-findings.dup.noneHint')} actions={<Button ref={firstRef} variant="primary" onClick={onClose}>{t('scr.report-findings.dup.done')}</Button>} />
      ) : (
        <div className="flex flex-col gap-4 pb-4">
          <div className="flex items-center justify-between gap-3">
            <Badge tone="warning" icon="alert-triangle">
              {t('scr.report-findings.dup.similarity', { pct: n(pair.similarity, { style: 'percent', maximumFractionDigits: 0 }) })}
            </Badge>
            <span className="text-sm text-muted tabular-nums">{t('scr.report-findings.dup.progress', { current: n(total - live.length + 1), total: n(total) })}</span>
          </div>
          <div className="grid grid-cols-[96px_minmax(0,1fr)_minmax(0,1fr)] overflow-hidden rounded-md border border-hairline text-md">
            <div className="bg-sunken" />
            {[a, b].map((f, i) => (
              <div key={f.id} className="flex flex-col gap-1 border-s border-hairline bg-sunken px-3 py-2">
                <span className="text-xs font-semibold text-muted">{i === 0 ? 'A' : 'B'}</span>
                <IdPill>{f.id}</IdPill>
              </div>
            ))}
            {rows.map((r) => {
              const differs = r.value(a) !== r.value(b);
              return (
                <div key={r.key} className="contents">
                  <div className="border-t border-hairline bg-sunken px-3 py-2 text-sm font-semibold text-muted">{r.label}</div>
                  {[a, b].map((f) => (
                    <div key={f.id} className={`min-w-0 border-s border-t border-hairline px-3 py-2 ${differs ? 'bg-warning-tint' : ''}`}>
                      <bdi dir="auto" className={r.key === 'description' ? 'line-clamp-3 block' : 'block'}>
                        {r.node ? r.node(f) : r.value(f)}
                      </bdi>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              ref={firstRef}
              variant="primary"
              onClick={() => {
                onKeep(a.id, b.id);
                next();
              }}
            >
              {t('scr.report-findings.dup.keepA')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                onKeep(b.id, a.id);
                next();
              }}
            >
              {t('scr.report-findings.dup.keepB')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setSkipped(new Set([...skipped, `${pair.a}|${pair.b}`]));
                next();
              }}
            >
              {t('scr.report-findings.dup.skip')}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
