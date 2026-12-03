import { useMemo } from 'react';
import { translate, useI18n, formatDate } from '../../../i18n';
import { Badge, RiskTierBadge } from '../../../kit/data';
import { useExportOptions } from '../../_lib';
import { useReportFacts } from '../../_lib/useReportFacts';
import { useReportSummary } from '../../_lib/useReportSummary';
import { LIcon } from './icons';
import type { DetailsValues } from './detailsModel';

/**
 * Live schematic of the PDF cover. It follows the REPORT language (not the UI language): the paper is always laid out
 * in the language of the generated report, so a Hebrew UI can preview an English cover and the other way round.
 */
export function CoverPreview({ v }: { v: DetailsValues }) {
  const { t } = useI18n();
  const [options] = useExportOptions();
  const lang = options.language;
  const dir = lang === 'he' ? 'rtl' : 'ltr';
  const url = useMemo(() => (v.coverImage && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(v.coverImage) : null), [v.coverImage]);
  const { score, tier } = useReportSummary();
  const { productId } = useReportFacts();
  const range = v.scanFrom && v.scanTo ? `${formatDate(lang, v.scanFrom, { dateStyle: 'medium' })} – ${formatDate(lang, v.scanTo, { dateStyle: 'medium' })}` : '—';
  const L = (key: Parameters<typeof translate>[1]) => translate(lang, key);

  return (
    <div className="flex flex-col gap-4" data-testid="cover-preview">
      <div
        dir={dir}
        role="img"
        aria-label={t('scr.report-details.cover.aria', { client: v.client || t('scr.report-details.cover.noClient') })}
        className="relative flex aspect-[3/4] w-full flex-col overflow-hidden rounded-sm border border-hairline-strong bg-raised shadow-3"
      >
        <span aria-hidden="true" className="h-1.5 shrink-0 bg-accent" />
        <div className="flex flex-1 flex-col gap-3 px-6 pt-5 pb-3">
          <p className="text-xs font-semibold tracking-wide text-muted">{v.organization || L('scr.report-details.cover.noOrg')}</p>
          <div className="grid h-24 shrink-0 place-items-center overflow-hidden rounded-sm bg-sunken text-subtle">{url ? <img src={url} alt="" className="size-full object-cover" /> : <LIcon name="upload" size={22} />}</div>
          <h3 className="text-xl leading-tight font-bold text-heading">{L('scr.report-details.cover.title')}</h3>
          <p dir="auto" className="text-md leading-snug font-semibold text-ink">
            {v.client || L('scr.report-details.cover.noClient')}
          </p>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
            <dt className="text-muted">{L('scr.report-details.cover.product')}</dt>
            <dd className="text-ink">
              <bdi dir="ltr">
                {productId ? `${productId} ` : ''}v{v.version || '—'}
              </bdi>
            </dd>
            <dt className="text-muted">{L('scr.report-details.cover.scan')}</dt>
            <dd className="text-ink">{range}</dd>
            <dt className="text-muted">{L('scr.report-details.cover.prepared')}</dt>
            <dd className="text-ink">{[v.consultant, v.team].filter(Boolean).join(' · ') || '—'}</dd>
            <dt className="text-muted">{L('scr.report-details.cover.date')}</dt>
            <dd className="text-ink">{v.reportDate ? formatDate(lang, v.reportDate, { dateStyle: 'long' }) : '—'}</dd>
          </dl>
          {v.coverNote.trim() && (
            <p dir="auto" className="mt-auto line-clamp-3 border-s-2 border-accent ps-2 text-xs leading-relaxed text-muted">
              {v.coverNote}
            </p>
          )}
        </div>
        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-hairline px-6 py-2 text-[11px] text-muted">
          <span dir="auto" className="truncate">
            {v.footer || '—'}
          </span>
          <span aria-hidden="true">1</span>
        </footer>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone="neutral" icon="globe">
          {lang === 'he' ? t('scr.report-details.lang.he') : t('scr.report-details.lang.en')} · {dir.toUpperCase()}
        </Badge>
        <RiskTierBadge tier={tier} score={score} />
        <span className="text-xs text-muted">{t('scr.report-details.cover.liveHint')}</span>
      </div>
    </div>
  );
}
