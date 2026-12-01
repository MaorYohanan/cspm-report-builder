import type { useI18n } from '../../../i18n';
import { confirm } from '../../../kit/overlays';
import { MEMORY_KINDS } from '../../../lib/memoryKinds';
import type { MemoryEntry } from '../../../mocks';
import { countMemory } from '../../_shared-memory';

type I18n = ReturnType<typeof useI18n>;

const LIST_LIMIT = 5;

/**
 * Confirm for removing memory entries from a product. States the consequence for the findings AND the server's side effect:
 * a removal also clears the entries of the same rule and source in the same subscription, so it removes UP TO `reach` entries
 * (never "exactly N"). Always danger-styled (focus on Cancel). Resolves true when confirmed.
 */
export function confirmRemoveFromProduct(i18n: I18n, list: readonly MemoryEntry[], reach: number, name: (e: MemoryEntry) => string): Promise<boolean> {
  const { t, tp, n } = i18n;
  const counts = countMemory(list);
  const parts = MEMORY_KINDS.filter((k) => counts[k] > 0).map((k) => t('scr.memory-ui.confirm.part.kind', { kind: t(`scr.product-memory.kind.${k}`), count: n(counts[k]) }));
  return confirm({
    title: tp('scr.product-memory.removeMany.title', list.length),
    message: [
      ...(list.length > 1 ? [t('scr.memory-ui.confirm.summary', { parts: parts.join(t('scr.memory-ui.confirm.sep')) })] : []),
      { list: list.slice(0, LIST_LIMIT).map(name) },
      ...(list.length > LIST_LIMIT ? [t('scr.memory-ui.confirm.more', { count: n(list.length - LIST_LIMIT) })] : []),
      tp('scr.product-memory.removeMany.warning', list.length),
      t('scr.product-memory.removeMany.reach', { count: n(list.length), max: n(reach) }),
    ],
    danger: true,
    confirmLabel: tp('scr.product-memory.removeMany.confirm', list.length),
    cancelLabel: t('common.cancel'),
  });
}
