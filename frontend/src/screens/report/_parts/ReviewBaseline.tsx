import { useState, type ReactNode } from 'react';
import { useBaselineCompare, type TrendBlock } from '../../../data/reviewBaseline';
import { useI18n, type MessageKey } from '../../../i18n';
import { versionLabel } from '../../../lib/versioning';
import { Banner, Card, IdPill, SeverityBadge, Skeleton, Table, type TableColumn } from '../../../kit/data';
import { Button, Select } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { REPORT, diffFor } from '../../../mocks';
import { LIcon } from './icons';
import { useReportFindings } from '../../_lib';
import { useReportFacts } from '../../_lib/useReportFacts';
import { baselineVersions, trendApplies, zombiesFor } from './reviewModel';
import { useBaselineRows } from './useBaselineRows';
import { READING } from './DetailTabs';
import { useTimers } from './reviewShared';

/* ------------------------------------------------------------------ baseline / regression (G4) */
type TrendPhase = 'ready' | 'loading' | 'fail';

interface BaselineCardProps {
  canWrite: boolean;
  baseline: string;
  /** LIVE: the report remembers that the baseline was confirmed (the sidecar flag; it does not say which version, so the default applies): no suggestion banner. */
  confirmed?: boolean;
  onBaselineChange: (v: string) => void;
  forceTrend?: TrendPhase | null;
}

/**
 * Mock mode: the fixture comparison (unchanged). Live mode: the real one (`LiveBaselineCard`, `data/reviewBaseline.ts`). Two components, so each
 * keeps its own hooks and the mock one never reaches the network.
 */
export function BaselineCard(props: BaselineCardProps) {
  const live = useReportFacts().live;
  return live ? <LiveBaselineCard canWrite={props.canWrite} baseline={props.baseline} confirmed={props.confirmed ?? false} onBaselineChange={props.onBaselineChange} /> : <MockBaselineCard {...props} />;
}

function MockBaselineCard({ canWrite, baseline, onBaselineChange, forceTrend }: BaselineCardProps) {
  const { t, n } = useI18n();
  const facts = useReportFacts();
  const reportFindings = useReportFindings();
  const versions = useBaselineRows();
  const baseVersion = versions.find((v) => v.version === baseline);
  const current = versions.find((v) => v.version === facts.version);
  // The comparison, the zombie list and the AI paragraph are fixture-backed until Phase 7: a live page shows a dash / none, never fixture data.
  const diff = !facts.live && baseline && baseline !== 'none' ? diffFor(REPORT.productId, baseline, facts.version) : undefined;
  const zombies = !facts.live && baseline && baseline !== 'none' ? zombiesFor(reportFindings) : [];
  const applies = baseline !== 'none' && trendApplies(baseline, facts.version);
  const [phase, setPhase] = useState<TrendPhase>(forceTrend ?? 'ready');
  const { later, clear } = useTimers();

  const regenerate = () => {
    clear();
    setPhase('loading');
    later(() => setPhase(forceTrend === 'fail' ? 'fail' : 'ready'), 1200);
  };

  const columns: TableColumn<ReturnType<typeof zombiesFor>[number]>[] = [
    { id: 'id', header: t('findings.col.id'), cell: (z) => <IdPill>{z.finding.id}</IdPill> },
    { id: 'title', header: t('findings.col.title'), cell: (z) => <bdi dir="auto" className="block max-w-[34ch] truncate">{z.finding.title}</bdi> },
    { id: 'sev', header: t('findings.col.severity'), cell: (z) => <SeverityBadge severity={z.finding.severity} /> },
    { id: 'last', header: t('scr.report-review.baseline.lastOpen'), cell: (z) => <span className="tabular-nums">v{z.lastOpenIn}</span> },
    { id: 'closed', header: t('scr.report-review.baseline.closedIn'), cell: (z) => <span className="tabular-nums">v{z.closedIn}</span> },
  ];

  const stat = (label: string, value: ReactNode) => (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-md border border-hairline bg-sunken px-3 py-2">
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd className="text-xl font-bold text-heading tabular-nums">{value}</dd>
    </div>
  );

  return (
    <Card headingLevel={2} title={t('scr.report-review.baseline.title')} subtitle={t('scr.report-review.baseline.subtitle')} bodyClassName="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex min-w-48 flex-col gap-1.5">
          <label id="baseline-label" className="text-sm font-medium text-heading">
            {t('scr.report-review.baseline.pick')}
          </label>
          <Select
            aria-label={t('scr.report-review.baseline.pick')}
            value={baseline}
            disabled={!canWrite}
            onValueChange={onBaselineChange}
            options={[...baselineVersions(versions).map((v) => ({ value: v, label: `v${v}`, description: versions.find((x) => x.version === v)?.date })), { value: 'none', label: t('scr.report-review.baseline.none') }]}
          />
        </div>
        {baseVersion && current && (
          <p className="pb-2 text-md text-muted">
            {t('scr.report-review.baseline.riskMove', { from: n(baseVersion.risk), to: n(current.risk) })}
          </p>
        )}
      </div>

      {baseline === 'none' ? (
        <Banner tone="warning">{t('scr.report-review.baseline.noneWarn')}</Banner>
      ) : (
        <>
          <dl className="grid grid-cols-4 gap-3">
            {stat(t('scr.report-review.baseline.new'), diff ? n(diff.added.length) : '—')}
            {stat(t('scr.report-review.baseline.fixed'), diff ? n(diff.removed.length) : '—')}
            {stat(t('scr.report-review.baseline.changed'), diff ? n(diff.changed.length) : '—')}
            {stat(t('scr.report-review.baseline.zombies'), n(zombies.length))}
          </dl>

          <section aria-labelledby="zombies-title" className="flex flex-col gap-2">
            <h3 id="zombies-title" className="text-md font-semibold text-heading">
              {t('scr.report-review.baseline.zombiesTitle')}
            </h3>
            <p className="text-sm text-muted">{t('scr.report-review.baseline.zombiesHint')}</p>
            <div className="overflow-hidden rounded-md border border-hairline">
              <Table data={zombies} columns={columns} getRowId={(z) => z.finding.id} caption={t('scr.report-review.baseline.zombiesTitle')} emptyState={<p className="px-4 py-6 text-center text-md text-muted">{t('scr.report-review.baseline.zombiesNone')}</p>} />
            </div>
          </section>

          <section aria-labelledby="trend-title" className="flex flex-col gap-3 rounded-md border border-hairline bg-sunken px-4 py-3" data-testid="trend">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="trend-title" className="flex items-center gap-1.5 text-md font-semibold text-heading">
                <LIcon name="sparkle" size={15} className="text-accent" />
                {t('scr.report-review.baseline.trendTitle')}
              </h3>
              {canWrite && applies && (
                <Button size="sm" variant="secondary" onClick={regenerate} loading={phase === 'loading'}>
                  {t('scr.report-review.baseline.trendRegenerate')}
                </Button>
              )}
            </div>
            {!applies ? (
              <Banner tone="info">{t('scr.report-review.baseline.trendMajor', { baseline: `v${baseline}`, current: `v${facts.version}` })}</Banner>
            ) : phase === 'loading' ? (
              <div role="status" aria-busy="true" className="flex flex-col gap-2">
                <span className="sr-only">{t('scr.report-review.baseline.trendLoading')}</span>
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-4/5" />
              </div>
            ) : phase === 'fail' ? (
              <Banner tone="danger" title={t('scr.report-review.baseline.trendFail')} action={<Button size="sm" variant="secondary" onClick={regenerate}>{t('scr.state.retry')}</Button>}>
                {t('scr.report-review.baseline.trendFailBody')}
              </Banner>
            ) : (
              <p dir="auto" className={`${READING} whitespace-pre-line`}>
                {diff?.narrative ?? t('scr.report-review.baseline.trendNone')}
              </p>
            )}
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <Icon name="info" width={13} height={13} />
              {t('scr.report-review.baseline.trendNote')}
            </p>
          </section>
        </>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ live */
const BLOCK_KEY: Record<Exclude<TrendBlock, 'notReady' | 'notMinor'>, MessageKey> = {
  noVersion: 'scr.report-live-p7.baseline.block.noVersion',
  noZombies: 'scr.report-live-p7.baseline.block.noZombies',
  tooMany: 'scr.report-live-p7.baseline.block.tooMany',
  viewer: 'scr.report-live-p7.baseline.block.viewer',
  aiOff: 'scr.report-live-p7.baseline.block.aiOff',
  aiChecking: 'scr.report-live-p7.baseline.block.aiChecking',
};

/** The only value `detectZombies` ever puts in `prevStatus` (the legacy Hebrew word for "excepted"). */
const PREV_EXCEPTED = 'הוחרג';

/**
 * The live baseline / regression preview (G4). Nothing here changes the export: the picker only steers this preview, the AI paragraph is written
 * only on a click, and a failure leaves the table. The Review-owned `baseline` prop is the explicit choice ('none' = not chosen yet): the card
 * suggests the legacy default and the user confirms it with one click (which marks the baseline as reviewed).
 */
function LiveBaselineCard({ canWrite, baseline, confirmed, onBaselineChange }: { canWrite: boolean; baseline: string; confirmed: boolean; onBaselineChange: (v: string) => void }) {
  const { t, n } = useI18n();
  const facts = useReportFacts();
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const chosen = picked ?? (baseline !== 'none' ? baseline : undefined);
  const c = useBaselineCompare(facts.productId, chosen);
  const { trend } = c;

  const choose = (v: string) => {
    setPicked(v);
    onBaselineChange(v);
  };

  const columns: TableColumn<(typeof c.zombies)[number]>[] = [
    { id: 'title', header: t('findings.col.title'), cell: (z) => <bdi dir="auto" className="block max-w-[44ch] truncate">{z.title}</bdi> },
    { id: 'sev', header: t('findings.col.severity'), cell: (z) => <SeverityBadge severity={z.severity} /> },
    { id: 'prev', header: t('scr.report-live-p7.baseline.colPrev'), cell: (z) => <bdi dir="auto">{z.prevStatus === PREV_EXCEPTED ? t('scr.report-live-p7.baseline.prevExcepted') : z.prevStatus}</bdi> },
  ];

  const stat = (label: string, value: ReactNode) => (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-md border border-hairline bg-sunken px-3 py-2">
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd className="text-xl font-bold text-heading tabular-nums">{value}</dd>
    </div>
  );
  const skeleton = (label: string) => (
    <div role="status" aria-busy="true" className="flex flex-col gap-2">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-4/5" />
    </div>
  );
  const retryAction = (onClick: () => void) => (
    <Button size="sm" variant="secondary" onClick={onClick}>
      {t('scr.state.retry')}
    </Button>
  );

  const hasPicker = c.published.length > 0;
  const suggested = canWrite && !confirmed && chosen === undefined && c.baseline !== null && c.baseline === c.defaultBaseline;

  let body: ReactNode = null;
  switch (c.status) {
    case 'inactive':
      break;
    case 'noProduct':
      body = <Banner tone="info">{t('scr.report-live-p7.baseline.noProduct')}</Banner>;
      break;
    case 'loadingVersions':
      body = skeleton(t('scr.report-live-p7.baseline.versionsLoading'));
      break;
    case 'versionsError':
      body = (
        <Banner tone="danger" title={t('scr.report-live-p7.baseline.versionsError')} action={retryAction(c.retry)}>
          {t('scr.report-live-p7.baseline.versionsErrorBody')}
        </Banner>
      );
      break;
    case 'noPublished':
      body = <Banner tone="info">{t('scr.report-live-p7.baseline.noPublished')}</Banner>;
      break;
    case 'none':
      body = <Banner tone="info">{t('scr.report-live-p7.baseline.noneNote')}</Banner>;
      break;
    case 'noBaseline':
      body = <Banner tone="info">{t(c.currentVersion ? 'scr.report-live-p7.baseline.noBaseline' : 'scr.report-live-p7.baseline.noVersion')}</Banner>;
      break;
    case 'loading':
      body = skeleton(t('scr.report-live-p7.baseline.loading'));
      break;
    case 'error':
      body = (
        <Banner tone="danger" title={t('scr.report-live-p7.baseline.error')} action={retryAction(c.retry)}>
          {t('scr.report-live-p7.baseline.errorBody', { version: versionLabel(c.baseline ?? '') })}
        </Banner>
      );
      break;
    case 'ready':
      body = (
        <>
          <dl className="grid grid-cols-4 gap-3" data-testid="baseline-stats">
            {stat(t('scr.report-review.baseline.new'), n(c.diff?.added.length ?? 0))}
            {stat(t('scr.report-review.baseline.fixed'), n(c.diff?.removed.length ?? 0))}
            {stat(t('scr.report-review.baseline.changed'), n(c.diff?.changed.length ?? 0))}
            {stat(t('scr.report-review.baseline.zombies'), n(c.zombies.length))}
          </dl>

          <section aria-labelledby="zombies-title" className="flex flex-col gap-2">
            <h3 id="zombies-title" className="text-md font-semibold text-heading">
              {t('scr.report-review.baseline.zombiesTitle')}
            </h3>
            <p className="text-sm text-muted">{t('scr.report-live-p7.baseline.zombiesHint')}</p>
            <div className="overflow-hidden rounded-md border border-hairline">
              <Table data={c.zombies} columns={columns} getRowId={(z) => z.key} caption={t('scr.report-review.baseline.zombiesTitle')} emptyState={<p className="px-4 py-6 text-center text-md text-muted">{t('scr.report-review.baseline.zombiesNone')}</p>} />
            </div>
          </section>

          <section aria-labelledby="trend-title" className="flex flex-col gap-3 rounded-md border border-hairline bg-sunken px-4 py-3" data-testid="trend">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="trend-title" className="flex items-center gap-1.5 text-md font-semibold text-heading">
                <LIcon name="sparkle" size={15} className="text-accent" />
                {t('scr.report-review.baseline.trendTitle')}
              </h3>
              {canWrite && (
                <Button size="sm" variant="secondary" onClick={() => void trend.run()} loading={trend.status === 'working'} disabled={trend.block !== null}>
                  {t(trend.status === 'done' ? 'scr.report-live-p7.baseline.trendAgain' : 'scr.report-live-p7.baseline.trendWrite')}
                </Button>
              )}
            </div>
            {trend.status === 'working' ? (
              skeleton(t('scr.report-review.baseline.trendLoading'))
            ) : trend.status === 'error' ? (
              <Banner tone="danger" title={t('scr.report-review.baseline.trendFail')} action={retryAction(() => void trend.run())}>
                {trend.messageKey ? t(trend.messageKey) : null} {t('scr.report-live-p7.baseline.trendFailTable')}
              </Banner>
            ) : trend.status === 'done' ? (
              trend.text ? (
                <p dir="auto" className={`${READING} whitespace-pre-line`} data-testid="trend-text">
                  {trend.text}
                </p>
              ) : (
                <p className="text-md text-muted">{t('scr.report-live-p7.baseline.trendEmpty')}</p>
              )
            ) : trend.block === 'notMinor' ? (
              <Banner tone="info">{t('scr.report-live-p7.baseline.block.notMinor', { current: versionLabel(c.currentVersion ?? '') })}</Banner>
            ) : trend.block && trend.block !== 'notReady' ? (
              <p className="text-md text-muted">{t(BLOCK_KEY[trend.block])}</p>
            ) : (
              <p className="text-md text-muted">{t('scr.report-live-p7.baseline.trendIdle')}</p>
            )}
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <Icon name="info" width={13} height={13} />
              {t('scr.report-live-p7.baseline.note')}
            </p>
          </section>
        </>
      );
      break;
  }

  return (
    <Card headingLevel={2} title={t('scr.report-review.baseline.title')} subtitle={t('scr.report-review.baseline.subtitle')} bodyClassName="flex flex-col gap-5">
      {hasPicker && (
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex min-w-48 flex-col gap-1.5">
            <label id="baseline-label" className="text-sm font-medium text-heading">
              {t('scr.report-review.baseline.pick')}
            </label>
            <Select
              aria-label={t('scr.report-review.baseline.pick')}
              value={c.status === 'none' ? 'none' : (c.baseline ?? '')}
              placeholder={t('scr.report-review.baseline.pick')}
              disabled={!canWrite}
              onValueChange={choose}
              options={[
                ...c.published.map((v) => ({ value: v.version, label: versionLabel(v.version), ...(v.version === c.defaultBaseline ? { description: t('scr.report-live-p7.baseline.pickSuggested') } : {}) })),
                { value: 'none', label: t('scr.report-review.baseline.none') },
              ]}
            />
          </div>
          {c.baselineRisk !== null && c.status !== 'none' && <p className="pb-2 text-md text-muted">{t('scr.report-live-p7.baseline.riskBase', { risk: n(c.baselineRisk) })}</p>}
        </div>
      )}
      {suggested && c.baseline && (
        <Banner
          tone="info"
          action={
            <Button size="sm" variant="secondary" onClick={() => choose(c.baseline as string)}>
              {t('scr.report-live-p7.baseline.useSuggested', { version: versionLabel(c.baseline ?? '') })}
            </Button>
          }
        >
          {t('scr.report-live-p7.baseline.useSuggestedHint')}
        </Banner>
      )}
      {body}
    </Card>
  );
}
