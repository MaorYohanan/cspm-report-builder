import { useI18n } from '../../i18n';
import { ChipGroup } from '../../kit/forms';
import { MEMORY_FILTERS, type MemoryCounts, type MemoryFilterId } from './model';

const TONE = { all: 'neutral', exclude: 'neutral', acknowledge: 'info', dropped: 'neutral', temporary: 'accent' } as const;

/**
 * Kind filter directly above the memory table: All / Exclude / Acknowledge / Dropped / Temporary, each with a count.
 * One choice at a time; pressing the active chip goes back to All.
 */
export function MemoryStatusFilter({ value, onChange, counts, label }: { value: MemoryFilterId; onChange: (v: MemoryFilterId) => void; counts: MemoryCounts; label: string }) {
  const { t } = useI18n();
  const text = (id: MemoryFilterId) => (id === 'all' ? t('scr.memory-ui.filter.all') : t(`scr.product-memory.kind.${id}`));
  return (
    <ChipGroup
      aria-label={label}
      selection="single"
      value={[value]}
      onValueChange={(v) => onChange((v[0] as MemoryFilterId | undefined) ?? 'all')}
      options={MEMORY_FILTERS.map((id) => ({ value: id, label: text(id), count: counts[id], tone: TONE[id] }))}
    />
  );
}
