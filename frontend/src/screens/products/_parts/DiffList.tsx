import type { ReactNode } from 'react';
import { useDataMode } from '../../../api/dataMode';
import { useHrefFor } from '../../../app/hrefFor';
import { useI18n } from '../../../i18n';
import { EmptyState, IdPill, SeverityBadge } from '../../../kit/data';
import { AppLink, Icon } from '../../../kit/layout';
import { cx } from '../../../kit/shared/cx';
import { SEVERITY_RANK, type DiffFinding, type Severity } from '../../../mocks';
import type { ChangedFinding, FieldChange } from '../../../mocks/ext-products';

const VERDICT = { good: 'text-success', bad: 'text-danger', flat: 'text-ink' } as const;

/** Arrow between before and after (follows the reading direction). */
function Arrow({ verdict }: { verdict: keyof typeof VERDICT }) {
  return <Icon name="chevron" directional width={14} height={14} className={cx('shrink-0', VERDICT[verdict])} />;
}

/**
 * One field-level change: label, before, arrow, after. Severity and resource-count changes carry a good/bad verdict
 * (a higher severity or more affected resources is worse); the verdict is also spelled out for assistive tech.
 */
export function FieldChangeView({ change }: { change: FieldChange }) {
  const { t } = useI18n();
  let verdict: keyof typeof VERDICT = 'flat';
  let before: ReactNode = <bdi dir="ltr" className="font-mono">{change.from}</bdi>;
  let after: ReactNode = <bdi dir="ltr" className="font-mono">{change.to}</bdi>;
  if (change.field === 'severity') {
    const a = change.from as Severity;
    const b = change.to as Severity;
    verdict = SEVERITY_RANK[b] < SEVERITY_RANK[a] ? 'bad' : SEVERITY_RANK[b] > SEVERITY_RANK[a] ? 'good' : 'flat';
    before = <SeverityBadge severity={a} />;
    after = <SeverityBadge severity={b} />;
  } else if (change.field === 'resources') {
    verdict = Number(change.to) > Number(change.from) ? 'bad' : Number(change.to) < Number(change.from) ? 'good' : 'flat';
  } else if (change.field === 'exception') {
    before = <span>{t(`scr.product-compare.exception.${change.from}` as 'scr.product-compare.exception.none')}</span>;
    after = <span>{t(`scr.product-compare.exception.${change.to}` as 'scr.product-compare.exception.none')}</span>;
  } else if (change.field === 'note') {
    before = <span dir="auto">{change.from}</span>;
    after = <span dir="auto">{change.to}</span>;
  }
  return (
    <li className="flex flex-wrap items-center gap-2 text-sm">
      <span className="min-w-20 font-medium text-muted">{t(`scr.product-compare.field.${change.field}`)}</span>
      <span className="inline-flex items-center gap-2 text-ink">
        {before}
        <Arrow verdict={verdict} />
        {after}
      </span>
      {verdict !== 'flat' && <span className="sr-only">{t(verdict === 'good' ? 'kit.data.delta.good' : 'kit.data.delta.bad')}</span>}
    </li>
  );
}

export function DiffRow({ finding, kind }: { finding: DiffFinding | ChangedFinding; kind: 'added' | 'removed' | 'changed' }) {
  const { t } = useI18n();
  const hrefFor = useHrefFor();
  // A stored version's finding is not in the working report of the (not yet wired) report workspace: no "open" link in live mode.
  const canOpen = useDataMode() !== 'live';
  const changed = kind === 'changed' ? (finding as ChangedFinding) : null;
  return (
    <li className="relative flex flex-col gap-2 px-4 py-[var(--pad-block)]" data-testid={`diff-${kind}-${finding.id}`}>
      <div className="flex items-center gap-3">
        <SeverityBadge severity={finding.severity} />
        <IdPill>{finding.id}</IdPill>
        <p dir="auto" className={cx('min-w-0 flex-1 truncate text-md text-start', kind === 'removed' ? 'text-muted line-through decoration-hairline-strong' : 'text-ink')} title={finding.title}>
          {finding.title}
        </p>
        {canOpen && (
          <AppLink to={hrefFor('report-findings', { finding: finding.id })} aria-label={t('scr.product-compare.open', { id: finding.id })} className="kit-focus inline-flex shrink-0 items-center gap-1 rounded-sm text-sm font-medium text-accent hover:text-accent-hover hover:underline">
            {t('scr.product-compare.openShort')}
            <Icon name="external-link" width={13} height={13} />
          </AppLink>
        )}
      </div>
      {changed && (
        <div className="rounded-md bg-sunken px-3 py-2 ps-4">
          {changed.change && (
            <p dir="auto" className="mb-1 text-xs text-muted">
              {changed.change}
            </p>
          )}
          <ul aria-label={t('scr.product-compare.fieldsLabel', { id: finding.id })} className="flex flex-col gap-1">
            {changed.fields.map((f) => (
              <FieldChangeView key={`${f.field}-${f.from}-${f.to}`} change={f} />
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

export function DiffList({ rows, kind, emptyTitle }: { rows: Array<DiffFinding | ChangedFinding>; kind: 'added' | 'removed' | 'changed'; emptyTitle: string }) {
  if (rows.length === 0) return <EmptyState compact icon="check-circle" title={emptyTitle} />;
  return (
    <ul className="divide-y divide-hairline">
      {rows.map((r) => (
        <DiffRow key={r.id} finding={r} kind={kind} />
      ))}
    </ul>
  );
}
