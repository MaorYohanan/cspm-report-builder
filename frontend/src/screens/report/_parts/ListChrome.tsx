import { useI18n } from '../../../i18n';
import { SEV_BAR } from '../../../kit/data';
import { useHrefFor } from '../../../app/hrefFor';
import { AppLink, Icon } from '../../../kit/layout';
import { Tooltip } from '../../../kit/overlays';
import { cx } from '../../../kit/shared/cx';
import { SEVERITIES, type Severity } from '../../../mocks';

export interface SeverityBarProps {
  /** Counts that follow every filter except the severity one (so a pressed segment can be un-pressed with the others in view). */
  counts: Record<Severity, number>;
  value: readonly Severity[];
  onChange: (next: Severity[]) => void;
  className?: string;
}

/**
 * Thin stacked severity bar that doubles as the quick severity filter: one segment per severity, width follows the count,
 * each segment is a toggle button (24px hit area around the 8px bar). Counts are in the accessible name and the tooltip.
 */
export function SeverityBar({ counts, value, onChange, className }: SeverityBarProps) {
  const { t, n } = useI18n();
  const anyOn = value.length > 0;
  const shown = SEVERITIES.filter((s) => counts[s] > 0 || value.includes(s));
  const toggle = (s: Severity) => onChange(value.includes(s) ? value.filter((x) => x !== s) : [...value, s]);
  return (
    <div role="group" aria-label={t('scr.report-findings.filter.severityGroup')} data-testid="severity-bar" className={cx('flex h-6 w-52 shrink-0 items-center gap-0.5', className)}>
      {shown.length === 0 && <span role="img" aria-label={t('scr.report-findings.toolbar.sevNone')} className="block h-2 w-full rounded-pill bg-sunken" />}
      {shown.map((s) => {
        const on = value.includes(s);
        const params = { label: t(`severity.${s}`), count: n(counts[s]) };
        return (
          <Tooltip key={s} content={t('scr.report-findings.toolbar.sevTip', params)}>
            <button
              type="button"
              aria-pressed={on}
              aria-label={t('scr.report-findings.toolbar.sevSegment', params)}
              onClick={() => toggle(s)}
              style={{ flexGrow: Math.max(counts[s], 1) }}
              className="kit-focus group flex h-6 min-w-6 basis-0 cursor-pointer items-center [--kit-radius:var(--radius-sm)]"
            >
              <span aria-hidden="true" className={cx('block w-full rounded-pill transition-[height,opacity] duration-[var(--dur-fast)] group-hover:h-3', SEV_BAR[s], on ? 'h-3' : 'h-2', anyOn && !on && 'opacity-40')} />
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}

export interface ListHeaderProps {
  shown: number;
  total: number;
  counts: Record<Severity, number>;
  severities: readonly Severity[];
  onSeverities: (next: Severity[]) => void;
}

/** One quiet 32px line above the grid: "showing n of m" on the start side, the severity bar on the end side. */
export function ListHeader({ shown, total, counts, severities, onSeverities }: ListHeaderProps) {
  const { t, n } = useI18n();
  return (
    <div data-testid="list-header" className="flex h-8 shrink-0 items-center gap-4 border-b border-hairline bg-surface px-4">
      <span data-testid="result-summary" aria-live="polite" className="min-w-0 truncate text-sm text-muted tabular-nums">
        {t('scr.report-findings.filter.summary', { shown: n(shown), total: n(total) })}
      </span>
      <SeverityBar className="ms-auto" counts={counts} value={severities} onChange={onSeverities} />
    </div>
  );
}

export interface MemoryNoticeProps {
  count: number;
  loose: boolean;
  onToggleLoose: () => void;
  onDismiss: () => void;
}

/** Slim, dismissible, single-line notice pinned under the list: loose matches wait for a decision in Product Memory. */
export function MemoryNotice({ count, loose, onToggleLoose, onDismiss }: MemoryNoticeProps) {
  const { t, tp } = useI18n();
  const hrefFor = useHrefFor();
  const title = tp('scr.report-findings.memory.title', count);
  return (
    <div role="status" data-testid="memory-notice" className="flex h-9 shrink-0 items-center gap-3 border-t border-warning-border bg-warning-tint px-4 text-sm text-ink">
      <Icon name="alert-triangle" width={16} height={16} className="shrink-0 text-warning" />
      <span title={title} className="min-w-0 flex-1 truncate font-medium text-heading">
        {title}
      </span>
      <button type="button" aria-pressed={loose} onClick={onToggleLoose} className="kit-focus shrink-0 rounded-sm font-medium whitespace-nowrap text-accent underline underline-offset-2">
        {loose ? t('scr.report-findings.memory.showAll') : t('scr.report-findings.memory.show')}
      </button>
      <AppLink to={hrefFor('gov-memory')} className="inline-flex shrink-0 items-center gap-1 font-medium whitespace-nowrap text-accent underline underline-offset-2">
        {t('scr.report-findings.memory.linkShort')}
        <Icon name="external-link" width={13} height={13} />
      </AppLink>
      <button type="button" onClick={onDismiss} aria-label={t('common.close')} className="kit-focus grid size-6 shrink-0 place-items-center rounded-sm text-muted hover:bg-hover">
        <Icon name="x" width={14} height={14} />
      </button>
    </div>
  );
}
