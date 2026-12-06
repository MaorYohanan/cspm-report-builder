import { useHrefFor } from '../../../app/hrefFor';
import { useI18n } from '../../../i18n';
import { Banner, Card, IdPill, SEV_BAR } from '../../../kit/data';
import { AppLink } from '../../../kit/layout';
import { TitleText } from './common';
import { golden5Cards } from '../../../lib/report/html';
import { useExportOptions } from '../../_lib';
import { usePrintRows } from './reviewShared';

const sevBar = (severity: string): string => (SEV_BAR as Record<string, string>)[severity] ?? SEV_BAR.info;

/* ------------------------------------------------------------------ Golden 5 */
/**
 * Golden 5: AUTOMATIC and read-only (decision 4). The report builder takes no input here, so there is nothing to pin,
 * reorder or exclude: the card previews exactly what the PDF will print: the list comes from the report builder's own selector (`selectGolden5`
 * through `golden5Cards`, lib/report/html), so the preview and the PDF cannot disagree (the top 5 findings without an exception, by severity).
 * The only control is whether the chapter is included, and that lives in the Export step (one place for the export options).
 */
export function GoldenCard() {
  const { t, n } = useI18n();
  const hrefFor = useHrefFor();
  const [options] = useExportOptions();
  const cards = golden5Cards(usePrintRows());
  return (
    <Card headingLevel={2} title={t('scr.report-review.golden.title')} subtitle={t('scr.report-review.golden.subtitle')} bodyClassName="flex flex-col gap-4">
      {!options.golden5 && (
        <div data-testid="golden-off">
          <Banner tone="info" action={<AppLink to={hrefFor('report-export')} className="kit-focus rounded-xs text-sm font-medium text-accent underline underline-offset-2">{t('scr.report-review.options.edit')}</AppLink>}>
            {t('scr.report-review.golden.off')}
          </Banner>
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_240px] gap-5">
        <ol className="flex flex-col gap-1.5" aria-label={t('scr.report-review.golden.title')} data-testid="golden-list">
          {cards.map((c) => (
            <li key={`${c.rank}-${c.finding.id}`} data-finding-id={c.finding.id} className="flex items-center gap-2 rounded-md border border-hairline-strong bg-surface py-1.5 ps-2 pe-2">
              <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-pill bg-heading text-xs font-bold text-surface">
                {n(c.rank)}
              </span>
              <span aria-hidden="true" className={`h-5 w-1 shrink-0 rounded-pill ${sevBar(c.severity)}`} />
              <TitleText className="flex-1 text-md text-ink">{c.finding.title}</TitleText>
              <IdPill className="hidden text-xs @2xl:inline-block">{c.finding.id}</IdPill>
            </li>
          ))}
          {cards.length === 0 && <li className="text-md text-muted">{t('scr.report-review.golden.none')}</li>}
        </ol>
        <div aria-label={t('scr.report-review.golden.preview')} role="group" className="flex flex-col gap-2" data-testid="golden-preview">
          <p className="text-xs font-semibold text-muted">{t('scr.report-review.golden.preview')}</p>
          <div className="flex flex-col gap-2 rounded-sm border border-hairline-strong bg-raised p-3 shadow-2">
            <span className="h-1 w-1/2 rounded-pill bg-accent" aria-hidden="true" />
            <p className="text-sm font-bold text-heading">{t('scr.report-review.golden.previewTitle')}</p>
            <ol className="flex flex-col gap-1.5">
              {cards.map((c) => (
                <li key={`${c.rank}-${c.finding.id}`} className="flex items-center gap-1.5 text-xs text-ink">
                  <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-pill ${sevBar(c.severity)}`} />
                  <span className="font-semibold tabular-nums">{n(c.rank)}.</span>
                  <TitleText>{c.title}</TitleText>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
      <p className="text-sm text-muted">{t('scr.report-review.golden.auto')}</p>
    </Card>
  );
}
