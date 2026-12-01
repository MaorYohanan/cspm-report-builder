import { forwardRef } from 'react';
import { useI18n } from '../../i18n';
import { Button } from '../../kit/forms';
import { KitIcon } from '../../kit/forms/icons';

interface Props {
  /** Size of the selection: the bar acts on EXACTLY these entries. */
  count: number;
  onRemove: () => void;
  onClear: () => void;
  /** Set when the whole page is selected but more entries match the filter: offers "Select all N matching". */
  matching?: { total: number; onSelectAll: () => void } | undefined;
  /** Every matching entry is already selected (shown instead of the offer when the selection spans several pages). */
  allMatchingSelected?: boolean;
}

/** Bulk bar of the memory screens. The label is the selection count, never a status subset. Focusable (tabIndex -1) so the clean-up banner can move focus here. */
export const MemoryBulkBar = forwardRef<HTMLDivElement, Props>(function MemoryBulkBar({ count, onRemove, onClear, matching, allMatchingSelected }, ref) {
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
      <div className="ms-auto flex items-center gap-2">
        <Button variant="danger" size="sm" iconStart={<KitIcon name="trash" size={14} />} onClick={onRemove}>
          {tp('scr.memory-ui.bulk.remove', count)}
        </Button>
        <Button variant="ghost" size="sm" onClick={onClear}>
          {t('scr.memory-ui.bulk.clear')}
        </Button>
      </div>
    </div>
  );
});
