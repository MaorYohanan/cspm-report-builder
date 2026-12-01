import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useI18n } from '../../i18n';
import { Card, DeltaText, EmptyState, Skeleton, TIER_BAR, TIER_KEY, type Tier } from '../../kit/data';
import { Button, ChipGroup } from '../../kit/forms';
import { Icon } from '../../kit/layout';
import { alert, confirm, toast } from '../../kit/overlays';
import { cx } from '../../kit/shared/cx';
import type { ProductVersion } from '../../mocks';
import { compareVersions } from '../../mocks/ext-products';
import { ProductLayout } from '../_layouts';
import { StateGate, useProductParam, useScreenState } from '../_lib';
import { LocalIcon } from './_parts/common';
import { SaveVersionCard } from './_parts/SaveVersionCard';
import { useProductsStore } from './_parts/store';
import { TierTrendChart } from './_parts/TierTrendChart';
import { VersionRow, type VersionActions } from './_parts/VersionRow';

const TREND_MAX = 6;

function VersionsSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4" data-testid="state-loading">
      <span className="sr-only">{t('scr.state.loading')}</span>
      <div className="grid grid-cols-2 gap-4" aria-hidden="true">
        <Skeleton className="h-60 rounded-lg" />
        <Skeleton className="h-60 rounded-lg" />
      </div>
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-24 rounded-lg" />
      ))}
    </div>
  );
}

function TrendCard({ published }: { published: ProductVersion[] }) {
  const { t, n } = useI18n();
  const recent = published.slice(-TREND_MAX);
  const last = recent[recent.length - 1];
  const prev = recent[recent.length - 2];
  return (
    <Card title={t('scr.product-versions.trend.title')} subtitle={recent.length >= 2 ? t('scr.product-versions.trend.subtitle', { count: n(recent.length) }) : undefined}>
      {recent.length < 2 || !last || !prev ? (
        <EmptyState compact icon="trend-up" title={t('scr.product-versions.trend.needTitle')} hint={t('scr.product-versions.trend.needHint')} />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <DeltaText delta={{ value: last.risk - prev.risk, polarity: 'lower-is-better', label: t('scr.product-versions.trend.since', { version: prev.version }) }} />
            <ul className="flex flex-wrap items-center gap-3 text-xs text-muted" aria-label={t('scr.product-versions.trend.legend')}>
              {([1, 2, 3, 4] as Tier[]).map((tier) => (
                <li key={tier} className="flex items-center gap-1.5">
                  <span aria-hidden="true" className={cx('size-2.5 rounded-pill', TIER_BAR[tier])} />
                  {t(TIER_KEY[tier])}
                </li>
              ))}
            </ul>
          </div>
          <TierTrendChart label={t('scr.product-versions.trend.chart')} points={recent.map((v) => ({ label: `v${v.version}`, value: v.risk, tier: v.tier }))} />
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <Icon name="clock" width={13} height={13} />
            {t('scr.product-versions.trend.direction')}
          </p>
        </div>
      )}
    </Card>
  );
}

export function ProductVersions() {
  const { t, n } = useI18n();
  const navigate = useNavigate();
  const { canWrite, isAdmin } = useScreenState();
  const { product } = useProductParam();
  const allVersions = useProductsStore((s) => s.versions);
  const addVersion = useProductsStore((s) => s.addVersion);
  const publishVersion = useProductsStore((s) => s.publishVersion);
  const deleteVersion = useProductsStore((s) => s.deleteVersion);
  const [filter, setFilter] = useState<string[]>([]);
  const focus = useSearchParams()[0].get('focus');

  const versions = useMemo(() => allVersions.filter((v) => v.productId === product.id).sort((a, b) => compareVersions(a.version, b.version)), [allVersions, product.id]);
  const published = versions.filter((v) => v.status === 'published');
  const drafts = versions.filter((v) => v.status === 'draft');
  const newestFirst = [...versions].reverse();
  const shown = filter.length === 0 ? newestFirst : newestFirst.filter((v) => v.status === filter[0]);
  const latest = versions[versions.length - 1];

  const actions: VersionActions = {
    canWrite,
    isAdmin,
    onLoad: async (v) => {
      const ok = await confirm({
        title: t('scr.product-versions.load.title', { version: v.version }),
        message: [t('scr.product-versions.load.body'), t('scr.product-versions.load.body2')],
        danger: true,
        confirmLabel: t('scr.product-versions.load.confirm'),
        cancelLabel: t('common.cancel'),
      });
      if (!ok) return;
      toast.success(t('scr.product-versions.toast.loaded', { version: v.version }));
      void navigate(`/mock/report/findings?product=${product.id}`);
    },
    onCompare: (v) => {
      const idx = versions.findIndex((x) => x.id === v.id);
      const base = idx > 0 ? versions[idx - 1] : versions[idx + 1];
      const [from, to] = idx > 0 ? [base?.version, v.version] : [v.version, base?.version];
      void navigate(`/mock/products/compare?product=${product.id}&from=${from ?? v.version}&to=${to ?? v.version}`);
    },
    onJson: (v) => toast.info(t('scr.product-versions.toast.json', { name: `${product.name}-v${v.version}.json` })),
    onPdf: (v) => toast.info(v.status === 'draft' ? t('scr.product-versions.toast.pdfDraft', { version: v.version }) : t('scr.product-versions.toast.pdf', { version: v.version })),
    onPublish: async (v) => {
      const ok = await confirm({
        title: t('scr.product-versions.publish.title', { version: v.version }),
        message: [t('scr.product-versions.publish.body'), { list: [t('scr.product-versions.publish.l1'), t('scr.product-versions.publish.l2'), t('scr.product-versions.publish.l3')] }],
        confirmLabel: t('scr.product-versions.publish.confirm'),
        cancelLabel: t('common.cancel'),
      });
      if (!ok) return;
      publishVersion(v.id);
      toast.success(t('scr.product-versions.toast.published', { version: v.version }));
    },
    onDelete: async (v) => {
      if (v.status === 'published') {
        // The API answers 409: published versions are immutable and cannot be deleted.
        await alert({ title: t('scr.product-versions.delete.blockedTitle', { version: v.version }), message: [t('scr.product-versions.delete.blocked409'), t('scr.product-versions.delete.blockedHint')], tone: 'error', okLabel: t('scr.product-versions.delete.ok') });
        return;
      }
      const ok = await confirm({
        title: t('scr.product-versions.delete.title', { version: v.version }),
        message: t('scr.product-versions.delete.body'),
        danger: true,
        confirmLabel: t('scr.product-versions.delete.confirm'),
        cancelLabel: t('common.cancel'),
      });
      if (!ok) return;
      deleteVersion(v.id);
      toast.success(t('scr.product-versions.toast.deleted', { version: v.version }));
    },
  };

  const save = (label: string, note: string) => {
    addVersion(product.id, label, note);
    toast.success(t('scr.product-versions.toast.saved', { version: label }));
  };

  const startCheck = () => void navigate(`/mock/report/wiz-import?product=${product.id}&prefill=1`);
  const checkButton = canWrite ? (
    <Button variant="secondary" iconStart={<LocalIcon name="play" />} onClick={startCheck}>
      {t('scr.product-versions.newCheck')}
    </Button>
  ) : undefined;

  return (
    <ProductLayout width="wide" actions={checkButton}>
      <StateGate
        isEmpty={versions.length === 0}
        skeleton={<VersionsSkeleton />}
        onRetry={() => void navigate(0)}
        empty={{
          icon: 'products',
          title: t('scr.product-versions.empty.title'),
          hint: canWrite ? t('scr.product-versions.empty.hint') : t('scr.product-versions.empty.hintReadonly'),
          actions: canWrite ? (
            <Button variant="primary" iconStart={<LocalIcon name="play" />} onClick={startCheck}>
              {t('scr.product-versions.newCheck')}
            </Button>
          ) : undefined,
        }}
      >
        <div className="flex flex-col gap-6">
          <div className={cx('grid gap-4', canWrite ? 'grid-cols-[minmax(0,5fr)_minmax(0,6fr)]' : 'grid-cols-1')}>
            {canWrite && <SaveVersionCard labels={versions.map((v) => v.version)} summary={{ findings: product.openFindings, risk: product.risk, tier: product.tier }} onSave={save} />}
            <TrendCard published={published} />
          </div>

          <section aria-labelledby="timeline-title" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="timeline-title" className="text-xl font-semibold text-heading">
                {t('scr.product-versions.timeline.title')}
              </h2>
              <ChipGroup
                aria-label={t('scr.product-versions.filter.label')}
                selection="single"
                value={filter}
                onValueChange={setFilter}
                options={[
                  { value: 'draft', label: t('scr.product-versions.status.draft'), count: drafts.length },
                  { value: 'published', label: t('scr.product-versions.status.published'), count: published.length },
                ]}
              />
            </div>
            <p aria-live="polite" className="sr-only">
              {t('scr.product-versions.timeline.count', { count: n(shown.length) })}
            </p>
            {shown.length === 0 ? (
              <Card>
                <EmptyState compact icon="search-empty" title={t('scr.product-versions.filter.none')} />
              </Card>
            ) : (
              <ol aria-label={t('scr.product-versions.timeline.title')} className="ms-3 flex flex-col gap-3 border-s border-hairline-strong ps-6">
                {shown.map((v) => (
                  <VersionRow key={v.id} version={v} current={v.id === latest?.id} highlight={v.version === focus} actions={actions} />
                ))}
              </ol>
            )}
          </section>
        </div>
      </StateGate>
    </ProductLayout>
  );
}
