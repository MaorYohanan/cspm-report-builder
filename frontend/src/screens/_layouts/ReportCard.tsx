import { useId, useState, type ReactNode } from 'react';
import { useI18n, type MessageKey } from '../../i18n';
import { Badge, DeltaText, DistributionBar, RiskTierBadge, TIER_BAR, type ChartDatum } from '../../kit/data';
import { AppLink, Icon, ReportRail, type IconName } from '../../kit/layout';
import { cx } from '../../kit/shared/cx';
import { SEVERITIES, type Severity } from '../../mocks';
import { targetHref, type ReadinessItem, type ReadinessSeverity } from '../_lib/readiness';
import { useReportReadiness } from '../_lib/useReportReadiness';
import { useReportSummary } from '../_lib/useReportSummary';
import { RAIL_DEFAULT_OPEN, type ReportStepId } from './reportSteps';

/** A step-specific block at the bottom of the card (Details: live cover; Findings: Golden 5 + outline; ...). */
export interface RailSectionSpec {
  id: string;
  title: string;
  content: ReactNode;
}

const TONE: Record<Severity, ChartDatum['tone']> = { critical: 'critical', high: 'high', medium: 'medium', low: 'low', info: 'info' };
const ICON: Record<ReadinessSeverity, { name: IconName; cls: string }> = {
  blocker: { name: 'x-circle', cls: 'text-danger' },
  warning: { name: 'alert-triangle', cls: 'text-warning' },
  info: { name: 'info', cls: 'text-muted' },
  ok: { name: 'check-circle', cls: 'text-success' },
};
const TYPE_KEY: Record<ReadinessSeverity, MessageKey> = {
  blocker: 'scr.nav.rail.statusType.blocker',
  warning: 'scr.nav.rail.statusType.warning',
  info: 'scr.nav.rail.statusType.info',
  ok: 'scr.nav.rail.statusType.ok',
};

function Section({ title, hideTitle, children }: { title: string; hideTitle?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2.5 border-b border-hairline px-4 py-3.5 last:border-b-0">
      <h3 id={id} className={hideTitle ? 'sr-only' : 'text-sm font-semibold text-heading'}>
        {title}
      </h3>
      {children}
    </section>
  );
}

/** One line of the readiness list: spoken severity, the text, the step that owns it and the jump link. */
function ReadinessRow({ item }: { item: ReadinessItem }) {
  const { t, n } = useI18n();
  const icon = ICON[item.severity];
  const params = item.params ? Object.fromEntries(Object.entries(item.params).map(([k, v]) => [k, typeof v === 'number' ? n(v) : v])) : undefined;
  return (
    <li data-severity={item.severity} data-item={item.id} className="flex items-start gap-2 text-sm">
      <Icon name={icon.name} width={16} height={16} className={cx('mt-0.5 shrink-0', icon.cls)} />
      <span className="min-w-0 flex-1">
        <span className="sr-only">{t(TYPE_KEY[item.severity])}: </span>
        <span className={item.severity === 'ok' ? 'text-muted' : 'text-ink'}>{t(item.label, params)}</span>
        <span className="block text-xs text-muted">{t(`steps.${item.step}`)}</span>
      </span>
      {item.target && (
        <AppLink to={targetHref(item.target)} className="kit-focus shrink-0 rounded-xs text-xs font-medium whitespace-nowrap text-accent underline underline-offset-2 hover:text-accent-hover">
          {t(item.target.cta)}
        </AppLink>
      )}
    </li>
  );
}

/** The ONE readiness list of the report: open items first, passed checks folded behind a count. */
function ReadinessList({ items }: { items: readonly ReadinessItem[] }) {
  const { tp } = useI18n();
  const [showOk, setShowOk] = useState(false);
  const open = items.filter((i) => i.severity !== 'ok');
  const passed = items.filter((i) => i.severity === 'ok');
  const listId = useId();
  return (
    <div className="flex flex-col gap-2.5" data-testid="readiness-list">
      {open.length > 0 && (
        <ul className="flex flex-col gap-2.5" data-testid="readiness-open">
          {open.map((i) => (
            <ReadinessRow key={i.id} item={i} />
          ))}
        </ul>
      )}
      {passed.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={showOk}
            aria-controls={listId}
            onClick={() => setShowOk((v) => !v)}
            className="kit-focus flex items-center gap-1.5 self-start rounded-sm text-sm font-medium text-muted [--kit-radius:var(--radius-sm)] hover:text-heading"
          >
            <Icon name="check-circle" width={16} height={16} className="text-success" />
            {tp('scr.nav.rail.passed', passed.length)}
            <Icon name="chevron-down" width={13} height={13} className={cx('transition-transform duration-[var(--dur-fast)]', showOk && 'rotate-180')} />
          </button>
          <ul id={listId} hidden={!showOk} className="flex flex-col gap-2.5" data-testid="readiness-passed">
            {passed.map((i) => (
              <ReadinessRow key={i.id} item={i} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Collapsed strip: the risk score and the readiness count, stacked (numbers and icons, no rotated text). */
function Strip() {
  const { t, tp, n } = useI18n();
  const s = useReportSummary();
  const r = useReportReadiness();
  const status = r.blockers > 0 ? tp('scr.nav.step.blockers', r.blockers) : r.warnings > 0 ? tp('kit.layout.stepper.warnings', r.warnings) : t('scr.nav.rail.readyAll');
  const tone = r.blockers > 0 ? 'border-danger-border bg-danger-tint text-danger' : r.warnings > 0 ? 'border-warning-border bg-warning-tint text-warning' : 'border-success-border bg-success-tint text-success';
  return (
    <div data-testid="rail-strip" className="flex flex-col items-center gap-3">
      <span className="sr-only">{t('scr.nav.rail.stripSummary', { score: n(s.score), tier: t(`kit.data.tier.${s.tier}`), status })}</span>
      <div aria-hidden="true" className="flex flex-col items-center gap-1">
        <span className="text-2xl leading-none font-bold text-heading tabular-nums">{n(s.score)}</span>
        <span className={cx('h-1 w-8 rounded-pill', TIER_BAR[s.tier])} />
        <span className="text-xs text-muted">{t('scr.nav.rail.stripRisk')}</span>
      </div>
      <span aria-hidden="true" className={cx('grid size-8 place-items-center rounded-pill border text-sm font-bold tabular-nums', tone)}>
        {r.blockers + r.warnings > 0 ? <bdi dir="ltr">{n(r.blockers + r.warnings)}</bdi> : <Icon name="check" width={16} height={16} strokeWidth={2.4} />}
      </span>
    </div>
  );
}

/** Mini cover: a decorative thumbnail (the live cover is the Details section). */
function Thumbnail() {
  return (
    <div aria-hidden="true" className="relative flex h-[72px] w-14 shrink-0 flex-col justify-between overflow-hidden rounded-sm border border-hairline-strong bg-raised p-1.5 shadow-2">
      <span className="absolute inset-x-0 top-0 h-1 bg-accent" />
      <span className="mt-1 h-1 w-7 rounded-pill bg-hairline-strong" />
      <span className="h-1 w-9 rounded-pill bg-hairline" />
      <span className="h-1 w-5 rounded-pill bg-hairline" />
    </div>
  );
}

export interface ReportCardProps {
  step: ReportStepId;
  /** The step-specific blocks supplied by the screen (rendered last, in order). */
  sections?: readonly RailSectionSpec[];
  /** Findings: stretch to the row height and scroll inside. */
  fill?: boolean;
}

/**
 * The persistent "report card" rail of the four steps: identity, risk (score, tier, delta vs the previous version),
 * severity bar, THE readiness list, then the sections the current step supplies. Everything is derived from the report
 * store, so the numbers are the same on every step. Open / collapsed is remembered per step (documented defaults in
 * `RAIL_DEFAULT_OPEN`).
 */
export function ReportCard({ step, sections = [], fill = false }: ReportCardProps) {
  const { t, tp, n } = useI18n();
  const s = useReportSummary();
  const r = useReportReadiness();
  const data: ChartDatum[] = SEVERITIES.map((sev) => ({ key: sev, label: t(`severity.${sev}`), value: s.severity[sev], tone: TONE[sev] }));
  const summary = r.blockers + r.warnings === 0 ? t('scr.nav.rail.readyAll') : [r.blockers > 0 ? tp('scr.nav.step.blockers', r.blockers) : '', r.warnings > 0 ? tp('kit.layout.stepper.warnings', r.warnings) : ''].filter(Boolean).join(' · ');

  return (
    <ReportRail title={t('scr.nav.rail.title')} id={step} defaultOpen={RAIL_DEFAULT_OPEN[step]} fill={fill} strip={<Strip />}>
      <div data-testid="report-card">
        <Section title={t('scr.nav.rail.identity')} hideTitle>
          <div className="flex gap-3">
            <Thumbnail />
            <dl className="grid min-w-0 flex-1 gap-1.5 text-sm">
              <div>
                <dt className="text-xs text-muted">{t('scr.nav.rail.client')}</dt>
                <dd data-testid="rail-client" className="font-medium text-heading" dir="auto">
                  {s.client.trim() ? s.client : <span className="font-normal text-muted">{t('scr.report-live-a.rail.noClient')}</span>}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t('scr.nav.rail.product')}</dt>
                <dd className="flex flex-wrap items-center gap-2 font-medium text-heading">
                  <bdi dir="ltr" data-testid="rail-product">
                    {s.productId ? `${s.productId} ` : ''}v{s.version}
                  </bdi>
                  {!s.productId && <span className="text-xs font-normal text-muted">{t('scr.report-live-a.rail.noProduct')}</span>}
                  <Badge tone={s.status === 'draft' ? 'neutral' : 'success'}>{t(s.status === 'draft' ? 'scr.report-export.ver.statusDraft' : 'scr.report-export.ver.statusPublished')}</Badge>
                </dd>
              </div>
            </dl>
          </div>
        </Section>

        <Section title={t('scr.nav.rail.risk')}>
          <div className="flex items-end justify-between gap-3">
            <span data-testid="rail-score" className="text-4xl leading-none font-bold text-heading tabular-nums">
              {n(s.score)}
            </span>
            <div className="flex flex-col items-end gap-1">
              <RiskTierBadge tier={s.tier} />
              {s.delta !== null && s.previousVersion && <DeltaText delta={{ value: s.delta, polarity: 'lower-is-better', label: t('scr.nav.rail.vs', { version: s.previousVersion }) }} />}
            </div>
          </div>
          <DistributionBar legend="inline" label={t('scr.nav.rail.severity')} data={data} />
          <p data-testid="rail-counts" className="text-xs text-muted">
            {t('scr.nav.rail.severityHint', { counted: n(s.scoring), dismissed: n(s.dismissed) })}
          </p>
        </Section>

        <Section title={t('scr.nav.rail.readiness')}>
          <p data-testid="rail-readiness-summary" className={cx('text-sm font-medium', r.blockers > 0 ? 'text-danger' : r.warnings > 0 ? 'text-warning' : 'text-success')}>
            {summary}
          </p>
          <ReadinessList items={r.items} />
        </Section>

        {sections.map((sec) => (
          <Section key={sec.id} title={sec.title}>
            {sec.content}
          </Section>
        ))}
      </div>
    </ReportRail>
  );
}
