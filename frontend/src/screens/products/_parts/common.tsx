import type { SVGProps } from 'react';
import { useI18n } from '../../../i18n';
import { Badge } from '../../../kit/data';
import { cx } from '../../../kit/shared/cx';
import type { ProductVersion, ScanStatus } from '../../../mocks';

/* Small glyphs the kit icon sets do not have. Direction-neutral unless noted. */
const PATHS = {
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  swap: 'M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  play: 'M7 4.5v15l12-7.5z',
  compare: 'M7 4v16M17 4v16M3 8h8M13 16h8',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8z',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  rocket: 'M5 15c-1 1-2 4-2 6 2 0 5-1 6-2M14 4c3-1 6-1 7-1 0 1 0 4-1 7l-6 6-5-5zM9 9 5 8l-2 3 4 1M15 15l1 4-3 2-1-4',
  history: 'M4 5v5h5M4.5 10A8 8 0 1 1 5 14M12 8v4l3 2',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  refresh: 'M20 5v5h-5M4 19v-5h5M5.6 9A8 8 0 0 1 19 8l1 2M18.4 15A8 8 0 0 1 5 16l-1-2',
} as const;
export type LocalIconName = keyof typeof PATHS;

export function LocalIcon({ name, size = 16, className, ...rest }: Omit<SVGProps<SVGSVGElement>, 'name'> & { name: LocalIconName; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={cx('shrink-0', className)} {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Draft or published; a published version is immutable and carries a lock. */
export function VersionStatusBadge({ status }: { status: ProductVersion['status'] }) {
  const { t } = useI18n();
  return status === 'published' ? (
    <Badge tone="success" icon="lock">
      {t('scr.product-versions.status.published')}
    </Badge>
  ) : (
    <Badge tone="neutral" icon="edit">
      {t('scr.product-versions.status.draft')}
    </Badge>
  );
}

/** Three bold dots (the kit "more" glyph is too faint at 1.6px stroke). */
export function MoreIcon({ size = 18 }: { size?: number }) {
  return <LocalIcon name="more" size={size} strokeWidth={3} />;
}

const PIPELINE_STATUS: Record<ScanStatus, { tone: 'danger' | 'warning' | 'success' | 'neutral'; icon: 'alert-triangle' | 'clock' | 'check-circle' | 'minus' }> = {
  overdue: { tone: 'danger', icon: 'alert-triangle' },
  dueThisMonth: { tone: 'warning', icon: 'clock' },
  ok: { tone: 'success', icon: 'check-circle' },
  noScans: { tone: 'neutral', icon: 'minus' },
};

/**
 * Pipeline status in the legacy vocabulary: Overdue / Due this month / Upcoming / Never scanned (the backend's `upcoming` is the
 * "everything is fine" bucket and "never scanned" means no PUBLISHED version). One chip for the registry, the scans tab and Overview.
 */
export function ScanStatusChip({ status }: { status: ScanStatus }) {
  const { t } = useI18n();
  return (
    <Badge tone={PIPELINE_STATUS[status].tone} icon={PIPELINE_STATUS[status].icon}>
      {t(`scr.pipeline.status.${status}`)}
    </Badge>
  );
}
