import { useHrefFor } from '../../../app/hrefFor';
import { useI18n } from '../../../i18n';
import { AppLink } from '../../../kit/layout';
import type { RailSectionSpec } from '../../_layouts';
import { useReportFindings, useScreenState } from '../../_lib';
import { GoldenList, OutlineList } from './RailBody';

/**
 * Findings' blocks of the report card (also shown on its Wiz import side page): the Golden 5 and the PDF outline, both
 * derived from the report store, so they follow what is excluded or deleted in the list.
 */
export function useFindingsRailSections(): RailSectionSpec[] {
  const { t } = useI18n();
  const hrefFor = useHrefFor();
  const { isEmpty } = useScreenState();
  const list = useReportFindings(isEmpty);
  return [
    {
      id: 'golden',
      title: t('scr.report-findings.rail.golden'),
      content: (
        <div className="flex flex-col gap-3">
          <GoldenList list={list} />
          <AppLink to={hrefFor('report-review')} className="kit-focus self-start rounded-xs text-xs font-medium text-accent underline underline-offset-2">
            {t('scr.report-findings.rail.goldenEdit')}
          </AppLink>
        </div>
      ),
    },
    { id: 'outline', title: t('scr.report-findings.rail.outline'), content: <OutlineList list={list} /> },
  ];
}
