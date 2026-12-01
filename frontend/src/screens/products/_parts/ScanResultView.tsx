import { useI18n } from '../../../i18n';
import { Badge, Banner, StatCard } from '../../../kit/data';
import { WIZ_QUERY_TYPE_BY_ID, loc, type ScanQueryResult, type ScanResult } from '../../../mocks';
import { cx } from '../../../kit/shared/cx';
import { useScreenState } from '../../_lib';
import { UnmatchedMemoryPanel } from './UnmatchedMemoryPanel';

const STATUS: Record<ScanResult['status'], { tone: 'success' | 'warning' | 'danger' | 'accent'; icon: 'check-circle' | 'alert-triangle' | 'x-circle' | 'clock' }> = {
  done: { tone: 'success', icon: 'check-circle' },
  partial: { tone: 'warning', icon: 'alert-triangle' },
  failed: { tone: 'danger', icon: 'x-circle' },
  running: { tone: 'accent', icon: 'clock' },
};

export function ScanStatusBadge({ status }: { status: ScanResult['status'] }) {
  const { t } = useI18n();
  return (
    <Badge tone={STATUS[status].tone} icon={STATUS[status].icon}>
      {t(`scr.product-scans.status.${status}`)}
    </Badge>
  );
}

const TYPE_TONE: Record<ScanQueryResult['status'], 'success' | 'danger' | 'neutral'> = { ok: 'success', failed: 'danger', skipped: 'neutral' };
const TYPE_ICON: Record<ScanQueryResult['status'], 'check-circle' | 'x-circle' | 'minus'> = { ok: 'check-circle', failed: 'x-circle', skipped: 'minus' };

/**
 * Outcome of one scan: the headline (done / partial / failed, G2), what was imported and what the rules removed,
 * rules that were skipped or could not load, and every query type with its own status and error.
 */
export function ScanResultView({ scan }: { scan: ScanResult }) {
  const { t, tp, n, lang } = useI18n();
  const { canWrite } = useScreenState();
  const failedTypes = scan.queryTypes.filter((q) => q.status === 'failed');
  const headline =
    scan.status === 'partial'
      ? { tone: 'warning' as const, title: t('scr.product-scans.result.partialTitle'), body: tp('scr.product-scans.result.partialBody', failedTypes.length) }
      : scan.status === 'failed'
        ? { tone: 'danger' as const, title: t('scr.product-scans.result.failedTitle'), body: t('scr.product-scans.result.failedBody') }
        : scan.status === 'running'
          ? { tone: 'info' as const, title: t('scr.product-scans.result.runningTitle'), body: t('scr.product-scans.result.runningBody') }
          : { tone: 'success' as const, title: t('scr.product-scans.result.doneTitle'), body: t('scr.product-scans.result.doneBody') };
  return (
    <div className="flex flex-col gap-5" data-testid="scan-result" data-status={scan.status}>
      <Banner tone={headline.tone} title={headline.title}>
        {headline.body}
      </Banner>

      {scan.status !== 'running' && scan.status !== 'failed' && <UnmatchedMemoryPanel scanId={scan.id} canWrite={canWrite} />}

      <div className="grid grid-cols-3 gap-3">
        <StatCard label={t('scr.product-scans.result.fetched')} value={n(scan.fetched)} />
        <StatCard label={t('scr.product-scans.result.imported')} value={n(scan.imported)} edge={{ severity: 'low' }} />
        <StatCard label={t('scr.product-scans.result.excluded')} value={n(scan.excludedByRules)} hint={t('scr.product-scans.result.excludedHint')} edge={{ severity: 'info' }} />
      </div>

      {(scan.rulesLoadFailed || scan.skippedRules.length > 0) && (
        <section aria-labelledby="scan-rules" className="flex flex-col gap-2">
          <h3 id="scan-rules" className="text-md font-semibold text-heading">
            {t('scr.product-scans.result.rulesTitle')}
          </h3>
          {scan.rulesLoadFailed && <Banner tone="danger">{t('scr.product-scans.result.rulesLoadFailed')}</Banner>}
          {scan.skippedRules.length > 0 && (
            <ul className="divide-y divide-hairline rounded-md border border-hairline bg-surface">
              {scan.skippedRules.map((r) => (
                <li key={r.ruleId} className="flex items-start gap-3 px-3 py-2 text-sm">
                  <span className="mono-pill shrink-0">
                    <bdi dir="ltr">{r.ruleId}</bdi>
                  </span>
                  <span dir="auto" className="text-ink">
                    {r.reason}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section aria-labelledby="scan-types" className="flex flex-col gap-2">
        <h3 id="scan-types" className="text-md font-semibold text-heading">
          {t('scr.product-scans.result.typesTitle')}
        </h3>
        <ul className="divide-y divide-hairline overflow-hidden rounded-md border border-hairline bg-surface">
          {scan.queryTypes.map((q) => {
            const def = WIZ_QUERY_TYPE_BY_ID.get(q.type);
            return (
              <li key={q.type} className={cx('flex flex-col gap-1 px-3 py-2', q.status === 'failed' && 'bg-danger-tint')} data-testid={`type-${q.type}`}>
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-md text-ink">{def ? loc(def.label, lang) : q.type}</span>
                  <span className="tabular-nums text-sm text-muted">{n(q.count)}</span>
                  <Badge tone={TYPE_TONE[q.status]} icon={TYPE_ICON[q.status]}>
                    {t(`scr.product-scans.type.${q.status}`)}
                  </Badge>
                </div>
                {q.error && (
                  <p dir="ltr" className="font-mono text-xs text-danger">
                    {q.error}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
