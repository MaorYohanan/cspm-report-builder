import { useI18n, type MessageKey } from '../../../i18n';
import { Icon, type IconName } from '../../../kit/layout';
import { cx } from '../../../kit/shared/cx';
import { useReportReadiness, type ReadinessItem } from '../../_lib';

type ChapterStatus = 'ready' | 'needsReview' | 'missing';
const LOOK: Record<ChapterStatus, { icon: IconName; cls: string; key: MessageKey }> = {
  ready: { icon: 'check-circle', cls: 'text-success', key: 'scr.report-review.outline.ready' },
  needsReview: { icon: 'alert-triangle', cls: 'text-warning', key: 'scr.report-review.outline.needsReview' },
  missing: { icon: 'x-circle', cls: 'text-danger', key: 'scr.report-review.outline.missing' },
};

/**
 * Review's block of the report card: the chapters of the PDF with the state of each, read from the same readiness items
 * as the list above it (a warning on the summary is both a readiness line and a chapter that "needs review").
 */
export function ReviewOutline() {
  const { t } = useI18n();
  const r = useReportReadiness('review');
  const by = (id: string): ReadinessItem | undefined => r.items.find((i) => i.id === id);
  const of = (...ids: string[]): ChapterStatus => {
    const found = ids.map(by).filter((i): i is ReadinessItem => !!i);
    if (found.some((i) => i.severity === 'blocker')) return 'missing';
    return found.some((i) => i.severity === 'warning') ? 'needsReview' : 'ready';
  };
  const chapters: Array<{ id: string; label: MessageKey; status: ChapterStatus }> = [
    { id: 'cover', label: 'scr.report-findings.rail.outline.cover', status: of('details-missing') },
    { id: 'summary', label: 'scr.report-findings.rail.outline.summary', status: of('summary-missing', 'drafts') },
    { id: 'topics', label: 'scr.report-review.outline.topics', status: of('topics') === 'needsReview' ? 'missing' : 'ready' },
    { id: 'risk', label: 'scr.report-findings.rail.outline.risk', status: 'ready' },
    { id: 'golden', label: 'scr.report-review.outline.golden', status: 'ready' },
    { id: 'findings', label: 'scr.report-review.outline.findings', status: of('no-findings', 'loose', 'duplicates', 'owners') },
    { id: 'baseline', label: 'scr.report-review.outline.baseline', status: of('baseline') },
  ];
  return (
    <ol className="flex flex-col text-sm" data-testid="review-outline">
      {chapters.map((c) => {
        const look = LOOK[c.status];
        return (
          <li key={c.id} data-chapter={c.id} data-status={c.status} className="flex items-center gap-2 border-b border-dashed border-hairline py-1.5 last:border-b-0">
            <Icon name={look.icon} width={15} height={15} className={cx('shrink-0', look.cls)} />
            <span className="min-w-0 flex-1 text-ink">{t(c.label)}</span>
            <span className="shrink-0 text-xs text-muted">{t(look.key)}</span>
          </li>
        );
      })}
    </ol>
  );
}
