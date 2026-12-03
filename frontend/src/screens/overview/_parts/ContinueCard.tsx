import { useI18n } from '../../../i18n';
import { useHrefFor } from '../../../app/hrefFor';
import { Icon, AppLink, type IconName } from '../../../kit/layout';
import { cx } from '../../../kit/shared/cx';
import { useReportSteps } from '../../_layouts';
import { useReportSummary } from '../../_lib';
import { useReportFacts } from '../../_lib/useReportFacts';
import { APP_TIME_ZONE } from '../../../lib/tz';

/** Mini stepper bar colours on the navy "chrome" surface (sidebar tokens double as the inverse surface of the theme). */
const BAR = { done: 'bg-sidebar-strong', current: 'bg-sidebar-strong', attention: 'bg-sidebar-indicator', todo: 'bg-sidebar-border', disabled: 'bg-sidebar-border' } as const;
const ICON: Record<'done' | 'attention' | 'current' | 'todo' | 'disabled', IconName | null> = { done: 'check-circle', attention: 'alert-triangle', current: null, todo: null, disabled: 'lock' };

/** Hero card: the draft in progress with its mini stepper, last save and the one primary action (Continue). */
export function ContinueCard({ canWrite, onNewReport }: { canWrite: boolean; onNewReport: () => void }) {
  const { t, n, date } = useI18n();
  const hrefFor = useHrefFor();
  // The same step model as the strip, the step menu and the Back / Next bar: labels, states and notes can never disagree.
  const steps = useReportSteps(undefined);
  const summary = useReportSummary();
  const facts = useReportFacts();
  // Live: nothing in progress to continue while the working report is blank (no findings, no client).
  if (facts.live && summary.total === 0 && !facts.client.trim()) return null;
  const next = steps.find((s) => s.state !== 'done' && s.state !== 'disabled') ?? steps[1];
  const nextStep = next?.id;
  // The mock world lives in Israel time (a fixed sample); the live report's time is the browser's own.
  const zone = facts.live ? {} : { timeZone: APP_TIME_ZONE };
  const saved = facts.savedAt !== null ? date(facts.savedAt, { timeStyle: 'short', ...zone }) : null;
  const savedDay = facts.savedAt !== null ? date(facts.savedAt, { dateStyle: 'medium', ...zone }) : null;
  return (
    <section aria-labelledby="ov-continue-h" className="chrome grid gap-x-8 gap-y-5 rounded-xl border border-sidebar-border bg-sidebar p-6 text-sidebar-text shadow-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_auto] lg:items-center">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm font-semibold text-sidebar-indicator">
          <Icon name="edit" width={16} height={16} />
          {t('scr.overview.continue.eyebrow')}
        </p>
        <h2 id="ov-continue-h" className="mt-1 flex flex-wrap items-baseline gap-x-3 text-2xl font-bold text-sidebar-strong">
          {facts.productId ? <bdi dir="ltr">{facts.productId}</bdi> : <span dir="auto">{facts.client.trim() ? facts.client : t('scr.report-live-a.continue.untitled')}</span>}
          <span className="font-mono text-lg font-medium text-sidebar-muted">
            <bdi dir="ltr">v{facts.version}</bdi>
          </span>
        </h2>
        <p className="mt-1 text-sm text-sidebar-muted">
          {saved !== null && savedDay !== null ? t('scr.overview.continue.meta', { findings: n(summary.total), risk: n(summary.score), saved, day: savedDay }) : t('scr.report-live-a.continue.metaUnsaved', { findings: n(summary.total), risk: n(summary.score) })}
        </p>
      </div>

      <ol aria-label={t('steps.label')} className="grid grid-cols-4 gap-3">
        {steps.map((step) => {
          const isNext = step.id === nextStep;
          const kind = isNext ? 'current' : step.state;
          const icon = ICON[kind];
          return (
            <li key={step.id} className="min-w-0">
              <AppLink to={step.to ?? hrefFor('report-findings')} className="group flex flex-col gap-2 rounded-md py-1 outline-offset-4" aria-current={isNext ? 'step' : undefined}>
                <span aria-hidden="true" className={cx('block h-1 rounded-pill', BAR[kind === 'current' ? 'current' : step.state])} />
                <span className={cx('flex items-center gap-1.5 text-md font-semibold', kind === 'disabled' || kind === 'todo' ? 'text-sidebar-muted' : 'text-sidebar-strong')}>
                  {icon && <Icon name={icon} width={15} height={15} className={kind === 'attention' ? 'text-sidebar-indicator' : undefined} />}
                  <span className="truncate group-hover:underline">{step.label}</span>
                </span>
                {step.detail && <span className="text-xs text-sidebar-muted">{step.detail}</span>}
              </AppLink>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-col items-stretch gap-2 lg:items-center">
        <AppLink
          to={next?.to ?? hrefFor('report-findings')}
          className="kit-focus inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-sidebar-strong bg-sidebar-strong px-5 text-lg font-semibold whitespace-nowrap text-sidebar [--kit-radius:var(--radius-md)] hover:underline"
        >
          {t('scr.overview.continue.cta')}
          <Icon name="chevron" directional width={18} height={18} />
        </AppLink>
        {canWrite && (
          <button type="button" onClick={onNewReport} className="rounded-md px-2 py-1 text-sm font-medium text-sidebar-text underline-offset-4 hover:text-sidebar-strong hover:underline">
            {t('scr.overview.continue.new')}
          </button>
        )}
      </div>
    </section>
  );
}
