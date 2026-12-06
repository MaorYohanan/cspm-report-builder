import { useHrefFor } from '../../../app/hrefFor';
import { useI18n } from '../../../i18n';
import { Card } from '../../../kit/data';
import { AppLink, Icon } from '../../../kit/layout';
import { useExportOptions } from '../../_lib';

/* ------------------------------------------------------------------ report options */
/**
 * READ-ONLY summary of the export options. Language, severity sort and Golden 5 are ONE setting (`useExportOptions`, persisted in the legacy
 * keys) and the Export step is the only place that edits it (parity gap A18 / C1). The regression chapter is NOT an option of the main PDF
 * (decision D6): it lives in the baseline card below and in the PDF of a saved minor version, so its row is an explanation, not a switch.
 */
export function OptionsCard() {
  const { t } = useI18n();
  const hrefFor = useHrefFor();
  const [options] = useExportOptions();
  const on = (v: boolean) => (v ? t('scr.report-review.options.on') : t('scr.report-review.options.off'));
  const rows: Array<{ id: string; label: string; value: string }> = [
    { id: 'language', label: t('scr.report-review.options.language'), value: options.language === 'he' ? t('scr.report-details.lang.he') : t('scr.report-details.lang.en') },
    { id: 'sort', label: t('scr.report-review.options.sort'), value: on(options.severitySort) },
    { id: 'golden5', label: t('scr.report-review.golden.title'), value: on(options.golden5) },
    { id: 'regression', label: t('scr.report-review.options.regression'), value: t('scr.report-live-p7.review.options.regressionValue') },
  ];
  return (
    <Card
      headingLevel={2}
      title={t('scr.report-review.options.title')}
      subtitle={t('scr.report-review.options.readOnly')}
      actions={
        <AppLink to={hrefFor('report-export')} className="kit-focus inline-flex items-center gap-1 rounded-xs text-sm font-medium text-accent underline underline-offset-2">
          {t('scr.report-review.options.edit')}
          <Icon name="external-link" width={14} height={14} />
        </AppLink>
      }
      bodyClassName="flex flex-col gap-3"
    >
      <dl className="grid grid-cols-2 gap-3 @2xl:grid-cols-4" data-testid="options-summary">
        {rows.map((r) => (
          <div key={r.id} data-option={r.id} className="flex min-w-0 flex-col gap-0.5 rounded-md border border-hairline bg-sunken px-3 py-2">
            <dt className="text-xs font-semibold text-muted">{r.label}</dt>
            <dd className="text-md font-semibold text-heading">{r.value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted" data-testid="regression-note">
        {t('scr.report-live-p7.review.options.regressionNote')}
      </p>
      {options.language === 'en' && <p className="text-xs text-muted">{t('scr.report-review.options.enNote')}</p>}
    </Card>
  );
}
