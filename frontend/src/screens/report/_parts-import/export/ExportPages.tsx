import { useI18n } from '../../../../i18n';
import { cx } from '../../../../kit/shared/cx';
import { formatBytes } from '../shared/format';
import { PREVIEW_PAGES, type PreviewPage } from './model';

export interface ExportPagesProps {
  pages: number;
  sizeBytes: number;
  page: PreviewPage;
  /** Opens the full preview on that page. */
  onOpen: (page: PreviewPage) => void;
  /** Live: say that the page count and size are a rough estimate (the real PDF is built by the server). */
  rough?: boolean;
}

/**
 * Export's block of the report card: the page strip (cover, summary, findings, each opens the full preview on that page)
 * and the estimate of pages and size. The big paper preview itself opens in the dialog.
 */
export function ExportPages({ pages, sizeBytes, page, onOpen, rough = false }: ExportPagesProps) {
  const { t, n, lang } = useI18n();
  return (
    <div className="flex flex-col gap-3" data-testid="export-pages">
      <ul className="flex items-end gap-2" aria-label={t('scr.report-export.preview.strip')}>
        {PREVIEW_PAGES.map((p, i) => (
          <li key={p}>
            <button
              type="button"
              disabled={pages === 0}
              aria-label={t('scr.report-export.rail.openPage', { page: n(i + 1) })}
              aria-current={p === page ? 'true' : undefined}
              onClick={() => onOpen(p)}
              className={cx('kit-focus flex h-20 w-14 flex-col gap-1.5 rounded-xs border bg-surface p-2 shadow-1 transition-shadow [--kit-radius:var(--radius-xs)] enabled:hover:shadow-2 disabled:opacity-60', p === page ? 'border-accent ring-2 ring-accent' : 'border-hairline')}
            >
              <span aria-hidden="true" className="h-1 w-full rounded-pill bg-sidebar-indicator" />
              <span aria-hidden="true" className="h-1 w-3/4 rounded-pill bg-hairline-strong" />
              <span aria-hidden="true" className="h-1 w-full rounded-pill bg-hairline" />
              <span aria-hidden="true" className="h-1 w-2/3 rounded-pill bg-hairline" />
              <span aria-hidden="true" className="h-1 w-5/6 rounded-pill bg-hairline" />
            </button>
          </li>
        ))}
        {pages > PREVIEW_PAGES.length && <li className="pb-1 ps-1 text-sm text-muted tabular-nums">+{n(pages - PREVIEW_PAGES.length)}</li>}
      </ul>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted">{t('scr.report-findings.rail.pages')}</dt>
          <dd data-testid="rail-pages" className="font-semibold text-heading tabular-nums">
            {pages > 0 ? <bdi dir="ltr">~{n(pages)}</bdi> : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('scr.report-export.rail.size')}</dt>
          <dd data-testid="rail-size" className="font-semibold text-heading tabular-nums">
            {pages > 0 ? <bdi dir="ltr">~{formatBytes(sizeBytes, lang)}</bdi> : '—'}
          </dd>
        </div>
      </dl>
      {rough && (
        <p className="text-xs text-muted" data-testid="rail-rough">
          {t('scr.report-live-p7.export.rail.rough')}
        </p>
      )}
    </div>
  );
}
