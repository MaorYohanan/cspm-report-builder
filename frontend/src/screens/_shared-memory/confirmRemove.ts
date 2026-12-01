import type { useI18n } from '../../i18n';
import { confirm } from '../../kit/overlays';
import type { MemoryEntry } from '../../mocks';
import { removeRisk } from './model';

type I18n = ReturnType<typeof useI18n>;

const LIST_LIMIT = 5;

/**
 * Confirm for removing EXACTLY the given entries. Summarises them by status and states the consequence precisely:
 * with an ACTIVE entry among them the finding reappears as active in the next report (danger styling, focus on
 * Cancel); with only stale / consumed entries the wording is softer. Resolves true when confirmed.
 */
export function confirmRemoveEntries(i18n: I18n, list: readonly MemoryEntry[], name: (e: MemoryEntry) => string): Promise<boolean> {
  const { t, tp, n } = i18n;
  const { counts, hasActive } = removeRisk(list);
  const parts = [
    ...(counts.stale > 0 ? [tp('scr.memory-ui.confirm.part.stale', counts.stale)] : []),
    ...(counts.active > 0 ? [tp('scr.memory-ui.confirm.part.active', counts.active)] : []),
    ...(counts.tempConsumed > 0 ? [tp('scr.memory-ui.confirm.part.tempConsumed', counts.tempConsumed)] : []),
  ];
  return confirm({
    title: tp('scr.memory-ui.confirm.title', list.length),
    message: [
      t('scr.memory-ui.confirm.summary', { parts: parts.join(t('scr.memory-ui.confirm.sep')) }),
      { list: list.slice(0, LIST_LIMIT).map(name) },
      ...(list.length > LIST_LIMIT ? [t('scr.memory-ui.confirm.more', { count: n(list.length - LIST_LIMIT) })] : []),
      hasActive ? tp('scr.memory-ui.confirm.activeWarning', counts.active) : t('scr.memory-ui.confirm.lowRisk'),
    ],
    danger: hasActive,
    confirmLabel: tp('scr.memory-ui.confirm.confirm', list.length),
    cancelLabel: t('common.cancel'),
  });
}
