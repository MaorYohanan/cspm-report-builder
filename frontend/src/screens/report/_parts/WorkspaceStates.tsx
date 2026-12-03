import { useNavigate } from 'react-router';
import { useHrefFor } from '../../../app/hrefFor';
import { useI18n } from '../../../i18n';
import { EmptyState, Skeleton } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { SEVERITIES } from '../../../mocks';
import { LIcon } from './icons';

/** Loading skeleton of the Findings step (list + detail placeholders). */
export function ListSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" data-testid="state-loading" className="flex min-h-0 flex-1 flex-col">
      <span className="sr-only">{t('scr.state.loading')}</span>
      <div className="flex min-h-0 flex-1" aria-hidden="true">
        <div className="flex w-[560px] flex-col border-e border-hairline">
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 border-b border-hairline px-4 py-3.5">
              <Skeleton className="size-4" />
              <Skeleton className="h-3 w-10" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-3.5 w-4/5" />
                <Skeleton className="h-3 w-1/3" />
              </div>
              <Skeleton className="size-8 rounded-pill" />
            </div>
          ))}
        </div>
        <div className="flex flex-1 flex-col gap-4 p-8">
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    </div>
  );
}

/** Empty report: what is missing and the two ways to fill it (import from Wiz, add by hand). */
export function EmptyFindings({ canWrite, onAdd }: { canWrite: boolean; onAdd: () => void }) {
  const { t, n } = useI18n();
  const navigate = useNavigate();
  const hrefFor = useHrefFor();
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-6 px-8 py-12" data-testid="state-empty">
      <EmptyState
        icon="inbox"
        title={t('scr.report-findings.empty.title')}
        hint={t('scr.report-findings.empty.hint')}
        actions={
          canWrite ? (
            <>
              <Button variant="primary" iconStart={<LIcon name="upload" size={16} />} onClick={() => void navigate(hrefFor('report-wiz-import'))}>
                {t('scr.report-findings.empty.import')}
              </Button>
              <Button variant="secondary" iconStart={<Icon name="plus" width={16} height={16} />} onClick={onAdd}>
                {t('scr.report-findings.filter.add')}
              </Button>
            </>
          ) : undefined
        }
      />
      <ul className="grid w-full grid-cols-5 gap-3" aria-label={t('scr.report-findings.empty.summary')}>
        {SEVERITIES.map((s) => (
          <li key={s} className="flex flex-col items-center gap-1 rounded-lg border border-hairline bg-surface px-3 py-3">
            <span className="text-2xl font-bold text-heading tabular-nums">{n(0)}</span>
            <span className="text-sm text-muted">{t(`severity.${s}`)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
