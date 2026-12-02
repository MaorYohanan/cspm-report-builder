import { forwardRef } from 'react';
import { useI18n } from '../../i18n';
import { Button } from '../../kit/forms';
import { KitIcon } from '../../kit/forms/icons';

interface Props {
  /** Size of the selection (the removal may clear more: see `removeMax`). */
  count: number;
  /** "Up to" bound of a removal (selection + entries of the same rule and source that go with them). Without it a generic sentence is shown. */
  removeMax?: number | undefined;
  onRemove: () => void;
  onClear: () => void;
  /** Set when the whole page is selected but more entries match the filter: offers "Select all N matching". */
  matching?: { total: number; onSelectAll: () => void } | undefined;
  /** Every matching entry is already selected (shown instead of the offer when the selection spans several pages). */
  allMatchingSelected?: boolean;
  /** A removal is running (live: one request per entry): the remove button shows progress and the bar ignores a second click. */
  busy?: boolean;
}

/** Bulk bar of the memory screens. The label is the selection count, never a status subset; the hint states that removal may clear same-rule entries too. */
export const MemoryBulkBar = forwardRef<HTMLDivElement, Props>(function MemoryBulkBar({ count, removeMax, onRemove, onClear, matching, allMatchingSelected, busy }, ref) {
  const { t, tp, n } = useI18n();
  return (
    <div ref={ref} tabIndex={-1} role="region" aria-label={t('scr.memory-ui.bulk.region')} data-testid="bulk-bar" className="kit-focus flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-accent bg-accent-tint px-4 py-2">
      <p className="text-md font-semibold text-heading" aria-live="polite">
        {tp('scr.memory-ui.bulk.selected', count)}
      </p>
      {matching && (
        <Button variant="ghost" size="sm" onClick={matching.onSelectAll}>
          {t('scr.memory-ui.bulk.selectMatching', { count: n(matching.total) })}
        </Button>
      )}
      {allMatchingSelected && !matching && <span className="text-sm text-muted">{t('scr.memory-ui.bulk.allMatching')}</span>}
      <p className="text-xs text-muted" data-testid="bulk-sweep-hint">
        {removeMax !== undefined && removeMax > count ? t('scr.gov-memory.sweep.bar', { max: n(removeMax) }) : t('scr.gov-memory.sweep.barGeneric')}
      </p>
      <div className="ms-auto flex items-center gap-2">
        <Button variant="danger" size="sm" iconStart={<KitIcon name="trash" size={14} />} loading={busy === true} onClick={onRemove}>
          {tp('scr.memory-ui.bulk.remove', count)}
        </Button>
        <Button variant="ghost" size="sm" disabled={busy === true} onClick={onClear}>
          {t('scr.memory-ui.bulk.clear')}
        </Button>
      </div>
    </div>
  );
});
