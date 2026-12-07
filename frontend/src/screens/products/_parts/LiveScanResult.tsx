import { useHrefFor } from '../../../app/hrefFor';
import type { UnmatchedMemory } from '../../../api/domain';
import type { LiveScanJob } from '../../../data/scans';
import { useI18n } from '../../../i18n';
import { Banner, StatCard } from '../../../kit/data';
import { AppLink } from '../../../kit/layout';
import { versionText } from '../../../lib/versioning';
import { SOURCE_KEY } from './helpers';

/**
 * Memory entries that matched no finding at scan time (the scan's `unmatched_memory`), READ-ONLY here: the live scan result only
 * lists them (source, subscription(s), title, reason). Removing one is a memory write and lives on the product's Memory tab.
 */
export function LiveUnmatchedMemory({ productId, entries }: { productId: string; entries: readonly UnmatchedMemory[] }) {
  const { t, tp } = useI18n();
  const hrefFor = useHrefFor();
  if (entries.length === 0) return null;
  return (
    <section aria-labelledby={`live-unmatched-${productId}`} data-testid="unmatched-memory" className="flex flex-col gap-3 rounded-lg border border-warning-border bg-warning-tint px-4 py-3">
      <header className="min-w-0">
        <h3 id={`live-unmatched-${productId}`} dir="auto" className="text-md font-semibold text-heading">
          {tp('scr.unmatched-memory.title', entries.length)}
        </h3>
        <p dir="auto" className="mt-0.5 text-sm text-ink">
          {t('scr.unmatched-memory.hint')}
        </p>
      </header>
      <ul className="flex flex-col divide-y divide-warning-border rounded-md border border-warning-border bg-surface">
        {entries.map((e, i) => (
          <li key={`${e.source}:${e.subscription}:${e.title}:${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
            <span className="rounded-sm border border-hairline-strong bg-sunken px-1.5 py-px text-xs text-muted">{t(SOURCE_KEY[e.source])}</span>
            <span className="min-w-0 flex-1">
              <bdi dir="ltr" className="me-2 font-mono text-xs text-muted">
                {e.subscriptions.join(', ')}
              </bdi>
              <strong dir="auto" className="font-semibold text-heading">
                {e.title}
              </strong>
              {e.reason && (
                <span dir="auto" className="text-muted">
                  {' '}
                  — {e.reason}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <AppLink to={hrefFor('product-memory', { productId })} className="kit-focus w-fit rounded-sm text-sm font-medium text-accent hover:underline">
        {t('scr.scans.live.unmatched.openMemory')}
      </AppLink>
    </section>
  );
}

/**
 * Outcome of a LIVE scan, from what GET .../scan-status returns: findings imported into the Major draft, findings removed by the
 * exclude rules, rules that were skipped or could not load, the unmatched memory. Per-query-type status is NOT exposed by the API,
 * so none is claimed. The server's error text (Hebrew sentence / exception message) is never shown.
 */
export function LiveScanResult({ job }: { job: LiveScanJob }) {
  const { t, tp, n } = useI18n();
  const p = job.progress;
  const headline =
    job.phase === 'done'
      ? { tone: 'success' as const, title: t('scr.product-scans.result.doneTitle'), body: t('scr.scans.live.doneBody', { version: versionText(job.version) }) }
      : job.phase === 'timeout'
        ? { tone: 'warning' as const, title: t('scr.scans.live.timeoutTitle'), body: t('scr.scans.live.timeoutBody') }
        : job.phase === 'failed'
          ? { tone: 'danger' as const, title: t('scr.product-scans.result.failedTitle'), body: t('scr.product-scans.result.failedBody') }
          : { tone: 'info' as const, title: t('scr.product-scans.result.runningTitle'), body: t('scr.product-scans.result.runningBody') };
  return (
    <div className="flex flex-col gap-5" data-testid="scan-result" data-status={job.phase}>
      <Banner tone={headline.tone} title={headline.title}>
        {headline.body}
      </Banner>

      {job.phase === 'done' && p && (
        <>
          <LiveUnmatchedMemory productId={job.productId} entries={p.unmatchedMemory} />
          <div className="grid grid-cols-2 gap-3">
            <StatCard label={t('scr.product-scans.result.imported')} value={n(p.findingsCount)} edge={{ severity: 'low' }} />
            <StatCard label={t('scr.product-scans.result.excluded')} value={n(p.excludedByRules)} hint={t('scr.product-scans.result.excludedHint')} edge={{ severity: 'info' }} />
          </div>
        </>
      )}

      {job.phase !== 'running' && p && (p.rulesLoadFailed || p.skippedRules.length > 0) && (
        <section aria-labelledby="scan-rules" className="flex flex-col gap-2">
          <h3 id="scan-rules" className="text-md font-semibold text-heading">
            {t('scr.product-scans.result.rulesTitle')}
          </h3>
          {p.rulesLoadFailed && <Banner tone="danger">{t('scr.product-scans.result.rulesLoadFailed')}</Banner>}
          {p.skippedRules.length > 0 && (
            <div className="flex flex-col gap-1.5 rounded-md border border-hairline bg-surface px-3 py-2 text-sm">
              <p dir="auto" className="text-ink">
                {tp('scr.scans.live.skippedRules', p.skippedRules.length)}
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {p.skippedRules.map((id) => (
                  <li key={id} className="mono-pill">
                    <bdi dir="ltr">{id}</bdi>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
