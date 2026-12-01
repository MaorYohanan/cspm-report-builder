import type { useI18n } from '../../i18n';
import { MEMORY_KINDS } from '../../lib/memoryKinds';
import { confirm } from '../../kit/overlays';
import type { MemoryEntry } from '../../mocks';
import { removalSpan, removeRisk } from './model';

type I18n = ReturnType<typeof useI18n>;

const LIST_LIMIT = 5;

/**
 * Confirm for removing the given entries. Summarises them by kind and states the consequence precisely: every removal makes the
 * finding reappear as active in the next report, so the dialog is always danger-styled (focus on Cancel). The server also clears
 * other entries of the same rule key and source in the same subscription, so the copy says "up to N", never "exactly N":
 * pass `all` (every loaded entry) to name the real bound, without it the generic sentence is shown. Resolves true when confirmed.
 */
export function confirmRemoveEntries(i18n: I18n, list: readonly MemoryEntry[], name: (e: MemoryEntry) => string, all?: readonly MemoryEntry[]): Promise<boolean> {
  const { t, tp, n } = i18n;
  const { counts } = removeRisk(list);
  const span = removalSpan(all ?? list, list);
  const parts = MEMORY_KINDS.filter((k) => counts[k] > 0).map((k) => t('scr.memory-ui.confirm.part.kind', { kind: t(`scr.product-memory.kind.${k}`), count: n(counts[k]) }));
  return confirm({
    title: tp('scr.memory-ui.confirm.title', list.length),
    message: [
      t('scr.memory-ui.confirm.summary', { parts: parts.join(t('scr.memory-ui.confirm.sep')) }),
      { list: list.slice(0, LIST_LIMIT).map(name) },
      ...(list.length > LIST_LIMIT ? [t('scr.memory-ui.confirm.more', { count: n(list.length - LIST_LIMIT) })] : []),
      tp('scr.memory-ui.confirm.warning', list.length),
      all ? t('scr.gov-memory.sweep.confirm', { max: n(span.max), count: n(span.selected) }) : t('scr.gov-memory.sweep.confirmGeneric', { count: n(span.selected) }),
      ...(span.extra > 0 ? [t('scr.gov-memory.sweep.extra', { extra: n(span.extra) })] : []),
    ],
    danger: true,
    confirmLabel: tp('scr.memory-ui.confirm.confirm', list.length),
    cancelLabel: t('common.cancel'),
  });
}
