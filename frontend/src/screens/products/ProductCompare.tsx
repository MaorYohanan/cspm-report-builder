import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import { useDiffNarrative, useVersionDiff, useVersions, type VersionDiffView } from '../../data';
import { useI18n } from '../../i18n';
import { Badge, Card, EmptyState, Skeleton, SkeletonText, StatCard, Tabs } from '../../kit/data';
import { Button, ChipGroup, Field, IconButton, SearchField, Select } from '../../kit/forms';
import { Icon } from '../../kit/layout';
import { inEnvironment, versionLabel, versionText } from '../../lib/versioning';
import { SEVERITIES, riskTier, type DiffFinding, type Severity } from '../../mocks';
import { ProductLayout } from '../_layouts';
import { StateGate, useProductParam } from '../_lib';
import { DiffList } from './_parts/DiffList';
import { LocalIcon } from './_parts/common';
import { useVersionStamp } from './_parts/helpers';

const NO_DIFF = (from: string, to: string): VersionDiffView => ({ from, to, added: [], removed: [], changed: [], unchanged: 0, riskBefore: 0, riskAfter: 0 });

function CompareSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4" data-testid="state-loading">
      <span className="sr-only">{t('scr.state.loading')}</span>
      <Skeleton className="h-16 rounded-lg" />
      <div className="grid grid-cols-5 gap-4" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-28 rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-28 rounded-lg" />
      <Skeleton className="h-64 rounded-lg" />
    </div>
  );
}

export function ProductCompare() {
  const { t, n, lang } = useI18n();
  const navigate = useNavigate();
  const live = useDataMode() === 'live';
  const stamp = useVersionStamp(false);
  const { productId } = useProductParam();
  const pid = productId ?? '';
  const [search, setSearch] = useSearchParams();
  const vs = useVersions(productId);
  const versions = useMemo(() => vs.data ?? [], [vs.data]);
  const labels = versions.map((v) => v.version);

  // The default pair stays inside ONE environment (versions are numbered per environment): the line of the newest version, when it has two.
  // Comparing across environments is still possible by picking the two versions by hand.
  const newestLine = inEnvironment(versions, versions.at(-1)?.environment ?? '');
  const pairFrom = newestLine.length >= 2 ? newestLine : versions;
  const defFrom = pairFrom[pairFrom.length - 2]?.version ?? '';
  const defTo = pairFrom[pairFrom.length - 1]?.version ?? '';
  const qFrom = search.get('from');
  const qTo = search.get('to');
  const from = qFrom && labels.includes(qFrom) ? qFrom : defFrom;
  const to = qTo && labels.includes(qTo) ? qTo : defTo;
  const setPair = (nextFrom: string, nextTo: string) => {
    const copy = new URLSearchParams(search);
    copy.set('from', nextFrom);
    copy.set('to', nextTo);
    setSearch(copy, { replace: true });
  };

  const [query, setQuery] = useState('');
  const [severities, setSeverities] = useState<string[]>([]);
  const [tab, setTab] = useState('added');

  // Mock: the fixture diff. Live: both stored versions are fetched and the diff is computed here (lib/versionDiff.ts, the legacy rules).
  const diffQ = useVersionDiff(pid, from, to, versions.length >= 2);
  const diff = diffQ.data ?? NO_DIFF(from, to);
  const unchanged = diff.unchanged;
  const narrative = useDiffNarrative({ productId: pid, from, to, diff: diffQ.data, forced: search.get('narrative') });
  const delta = diff.riskAfter - diff.riskBefore;
  // The page is ready when the version list AND the pair are; either failing is the page failing.
  const status = vs.status === 'error' || diffQ.status === 'error' ? 'error' : vs.status === 'loading' || (versions.length >= 2 && diffQ.status === 'loading') ? 'loading' : 'ready';
  const error = vs.error ?? diffQ.error;
  const refetch = () => {
    vs.refetch();
    diffQ.refetch();
  };

  const keep = <R extends DiffFinding>(rows: R[]): R[] => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => (severities.length === 0 || severities.includes(r.severity)) && (!q || `${r.id} ${r.title}`.toLowerCase().includes(q)));
  };
  const added = keep(diff.added);
  const removed = keep(diff.removed);
  const changed = keep(diff.changed);
  const everyFinding = [...diff.added, ...diff.removed, ...diff.changed];
  const noDifferences = everyFinding.length === 0;
  const sevCount = (s: Severity) => everyFinding.filter((f) => f.severity === s).length;

  const versionOptions = versions.map((v) => ({ value: v.version, label: `${versionLabel(v.version)} · ${t(`scr.product-versions.status.${v.status}`)} · ${stamp(v.savedAt)}` }));

  return (
    <ProductLayout width="wide">
      <StateGate status={status} error={error} isEmpty={versions.length < 2} skeleton={<CompareSkeleton />} onRetry={live ? refetch : () => void navigate(0)} empty={{ icon: 'products', title: t('scr.product-compare.need.title'), hint: t('scr.product-compare.need.hint') }}>
        <div className="flex flex-col gap-5">
          <Card>
            <div className="flex flex-wrap items-end gap-3">
              <Field label={t('scr.product-compare.baseline')} className="min-w-60 flex-1">
                <Select value={from} onValueChange={(v) => setPair(v, to)} options={versionOptions} />
              </Field>
              <IconButton variant="secondary" aria-label={t('scr.product-compare.swap')} onClick={() => setPair(to, from)}>
                <LocalIcon name="swap" size={18} />
              </IconButton>
              <Field label={t('scr.product-compare.target')} className="min-w-60 flex-1">
                <Select value={to} onValueChange={(v) => setPair(from, v)} options={versionOptions} />
              </Field>
            </div>
          </Card>

          {noDifferences ? (
            <Card>
              <EmptyState
                icon="check-circle"
                title={t('scr.product-compare.none.title')}
                hint={from === to ? t('scr.product-compare.none.same') : t('scr.product-compare.none.hint', { from: versionText(from), to: versionText(to) })}
                actions={
                  from === to ? (
                    <Button variant="secondary" onClick={() => setPair(defFrom, defTo)}>
                      {t('scr.product-compare.none.reset')}
                    </Button>
                  ) : undefined
                }
              />
            </Card>
          ) : (
            <>
              <section aria-label={t('scr.product-compare.summary')} className="grid grid-cols-5 gap-4">
                <StatCard edge={{ severity: 'high' }} label={t('scr.product-compare.stat.added')} value={n(diff.added.length)} hint={t('scr.product-compare.stat.addedHint')} />
                <StatCard edge={{ severity: 'low' }} label={t('scr.product-compare.stat.removed')} value={n(diff.removed.length)} hint={t('scr.product-compare.stat.removedHint')} />
                <StatCard edge={{ severity: 'medium' }} label={t('scr.product-compare.stat.changed')} value={n(diff.changed.length)} hint={t('scr.product-compare.stat.changedHint')} />
                <StatCard edge={{ severity: 'info' }} label={t('scr.product-compare.stat.unchanged')} value={n(unchanged)} hint={t('scr.product-compare.stat.unchangedHint')} />
                <StatCard
                  edge={{ tier: riskTier(diff.riskAfter) }}
                  label={t('scr.product-compare.stat.risk')}
                  value={
                    <span className="flex items-center gap-2" data-testid="risk-pair">
                      <span>{n(diff.riskBefore)}</span>
                      <Icon name="chevron" directional width={20} height={20} className="text-muted" />
                      <span>{n(diff.riskAfter)}</span>
                    </span>
                  }
                  hint={<bdi dir="ltr" className="font-mono">v{versionText(from)} → v{versionText(to)}</bdi>}
                  delta={{ value: delta, polarity: 'lower-is-better', label: t('scr.product-compare.stat.riskDelta') }}
                />
              </section>

              {narrative.status !== 'failed' && narrative.status !== 'off' && (
                <Card
                  title={
                    <span className="flex items-center gap-2">
                      <LocalIcon name="sparkle" size={18} className="text-accent" />
                      {t('scr.product-compare.ai.title')}
                    </span>
                  }
                  actions={<Badge tone="neutral">{t('scr.product-compare.ai.badge')}</Badge>}
                  footer={
                    narrative.status === 'ready' ? (
                      <div className="flex flex-col gap-1 text-xs text-muted">
                        <p>{t('scr.product-compare.ai.note')}</p>
                        {/* The endpoint has no language parameter: the text is always Hebrew. */}
                        {lang === 'en' && <p data-testid="narrative-hebrew-note">{t('scr.product-compare.ai.hebrewNote')}</p>}
                      </div>
                    ) : undefined
                  }
                >
                  {narrative.status === 'loading' ? (
                    <div role="status" aria-busy="true" data-testid="narrative-loading">
                      <span className="sr-only">{t('scr.product-compare.ai.loading')}</span>
                      <SkeletonText lines={3} />
                    </div>
                  ) : (
                    <p dir="auto" className="max-w-4xl text-md leading-relaxed text-ink" data-testid="narrative-text">
                      {/* /api/generate-diff-summary has no language parameter: the text is Hebrew whatever the UI language. */}
                      {narrative.text}
                    </p>
                  )}
                </Card>
              )}

              <Card flush bodyClassName="pb-0">
                <div className="flex flex-wrap items-center gap-3 border-b border-hairline px-5 pb-3">
                  <div className="w-64"><SearchField aria-label={t('scr.product-compare.search')} placeholder={t('scr.product-compare.search')} value={query} onValueChange={setQuery} inputSize="sm" /></div>
                  <ChipGroup
                    aria-label={t('scr.product-compare.severity')}
                    value={severities}
                    onValueChange={setSeverities}
                    options={SEVERITIES.filter((s) => sevCount(s) > 0).map((s) => ({ value: s, label: t(`severity.${s}`), count: sevCount(s), tone: s }))}
                    showSummary
                  />
                </div>
                <Tabs
                  label={t('scr.product-compare.tabs')}
                  value={tab}
                  onValueChange={setTab}
                  className="px-1"
                  contentClassName="pt-0"
                  items={[
                    { value: 'added', label: t('scr.product-compare.tab.added'), count: added.length, content: <DiffList rows={added} kind="added" emptyTitle={t('scr.product-compare.tab.emptyAdded')} /> },
                    { value: 'removed', label: t('scr.product-compare.tab.removed'), count: removed.length, content: <DiffList rows={removed} kind="removed" emptyTitle={t('scr.product-compare.tab.emptyRemoved')} /> },
                    { value: 'changed', label: t('scr.product-compare.tab.changed'), count: changed.length, content: <DiffList rows={changed} kind="changed" emptyTitle={t('scr.product-compare.tab.emptyChanged')} /> },
                  ]}
                />
                <p className="border-t border-hairline px-5 py-3 text-xs text-muted" data-testid="diff-identity-note">
                  {t('scr.product-compare.idNote')}
                </p>
              </Card>
            </>
          )}
          <p className="sr-only" aria-live="polite">
            {t('scr.product-compare.live', { from: versionText(from), to: versionText(to), risk: n(delta) })}
          </p>
        </div>
      </StateGate>
    </ProductLayout>
  );
}
