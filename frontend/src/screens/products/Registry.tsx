import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import type { ProductInput, ProductSummary } from '../../api/domain';
import { messageKeyOf } from '../../api/errorMessages';
import { isApiError } from '../../api/errors';
import { useCan } from '../../api/session';
import { useProducts } from '../../data';
import { useI18n } from '../../i18n';
import { Badge, Card, EmptyState, EnvChip, RiskTierBadge, Skeleton, SkeletonText, Table, type SortDir, type TableColumn, type TableSort } from '../../kit/data';
import { Button, ChipFilter, SearchField, SegmentedControl, Select } from '../../kit/forms';
import { KitIcon } from '../../kit/forms/icons';
import { AppLink, Icon, useStoredString } from '../../kit/layout';
import { confirm, toast } from '../../kit/overlays';
import { SUGGESTED_ENVS } from '../../lib/productRules';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { LocalIcon, ScanStatusChip, VersionStatusBadge } from './_parts/common';
import { isolate, useRelativeDay, useTimelineHref } from './_parts/helpers';
import { ProductCard, ProductMenu, type ProductActions, type ProductRowModel } from './_parts/ProductCard';
import { ProductFormDrawer } from './_parts/ProductFormDrawer';
import { productErrorsFromApi, type ProductErrors } from './_parts/validate';

type View = 'grid' | 'list';
/** Sortable columns of the table (the grid's sort menu offers the four of them that a card shows). */
type SortId = 'name' | 'owner' | 'env' | 'version' | 'risk' | 'scan' | 'nextDue' | 'status';
const FIRST_DIR: Record<SortId, SortDir> = { name: 'asc', owner: 'asc', env: 'asc', version: 'desc', risk: 'desc', scan: 'asc', nextDue: 'asc', status: 'asc' };
/** Most urgent first: an overdue product sorts before one due this month, before a healthy one, before one never scanned. */
const STATUS_RANK: Record<string, number> = { overdue: 0, dueThisMonth: 1, ok: 2, noScans: 3 };
const GRID_SORTS = ['risk', 'name', 'scan', 'owner'] as const satisfies readonly SortId[];

/** '1.10' > '1.9': compare the numeric parts, not the text. */
function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split('.').map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Same storage key as the legacy registry, so the remembered choice survives the cutover. */
const VIEW_KEY = 'products-view-mode';

function RegistrySkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-5" data-testid="state-loading">
      <span className="sr-only">{t('scr.state.loading')}</span>
      <div className="flex gap-3" aria-hidden="true">
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-9 w-36" />
        <Skeleton className="h-9 w-36" />
        <Skeleton className="h-9 w-28" />
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-4" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="rounded-lg border border-hairline bg-surface p-5">
            <Skeleton className="mb-2 h-5 w-1/2" />
            <Skeleton className="mb-5 h-3 w-1/3" />
            <Skeleton className="mb-4 h-9 w-2/3" />
            <SkeletonText lines={2} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Onboarding({ canWrite, onNew }: { canWrite: boolean; onNew: () => void }) {
  const { t } = useI18n();
  const steps = [
    { icon: 'products' as const, title: t('scr.products-registry.onboard.s1.title'), body: t('scr.products-registry.onboard.s1.body') },
    { icon: 'search' as const, title: t('scr.products-registry.onboard.s2.title'), body: t('scr.products-registry.onboard.s2.body') },
    { icon: 'check-circle' as const, title: t('scr.products-registry.onboard.s3.title'), body: t('scr.products-registry.onboard.s3.body') },
  ];
  return (
    <div className="flex flex-col gap-8" data-testid="state-empty">
      <EmptyState
        icon="products"
        title={t('scr.products-registry.empty.title')}
        hint={canWrite ? t('scr.products-registry.empty.hint') : t('scr.products-registry.empty.hintReadonly')}
        actions={
          canWrite ? (
            <Button variant="primary" iconStart={<KitIcon name="plus" size={16} />} onClick={onNew}>
              {t('scr.products-registry.new')}
            </Button>
          ) : undefined
        }
      />
      <ol className="mx-auto grid w-full max-w-4xl grid-cols-3 gap-4">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-3 rounded-lg border border-hairline bg-surface p-4">
            <span className="grid size-8 shrink-0 place-items-center rounded-pill bg-accent-tint font-semibold text-heading">{i + 1}</span>
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 font-semibold text-heading">
                <Icon name={s.icon} width={16} height={16} className="text-muted" />
                {s.title}
              </p>
              <p className="mt-1 text-sm text-muted">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function Registry() {
  const { t, tp, n, date } = useI18n();
  const navigate = useNavigate();
  const relDay = useRelativeDay();
  const timelineHref = useTimelineHref();
  const mode = useDataMode();
  const { readonly, isEmpty: forcedEmpty } = useScreenState();
  // Role gates: editor creates / edits, admin deletes (the backend's require_role). Closed while the live session loads.
  const canWrite = useCan('editor') && !readonly;
  const isAdmin = useCan('admin');
  const { data, status, error, refetch, actions: productActions } = useProducts();
  const products = useMemo(() => data ?? [], [data]);

  // The table is the default view (sortable headers); cards stay one click away. A remembered choice wins.
  const [viewRaw, setView] = useStoredString(VIEW_KEY, 'list');
  const view: View = viewRaw === 'grid' ? 'grid' : 'list';
  const [query, setQuery] = useState('');
  const [env, setEnv] = useState<string>('all');
  const [tier, setTier] = useState<'all' | '1' | '2' | '3' | '4'>('all');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [sort, setSort] = useState<TableSort>({ id: 'risk', dir: 'desc' });
  const [editor, setEditor] = useState<{ product: ProductSummary | null; initial?: ProductInput } | null>(null);

  const models = useMemo<ProductRowModel[]>(
    () => products.map((product) => ({ product, latest: product.latestVersion && product.latestStatus ? { version: product.latestVersion, status: product.latestStatus } : undefined, trend: product.trend ?? [] })),
    [products],
  );

  const overdueCount = models.filter((m) => m.product.scanStatus === 'overdue').length;
  // Environment is free text: the filter offers the usual names plus every value really in use.
  const envOptions = useMemo(() => [...new Set([...SUGGESTED_ENVS, ...products.map((p) => p.env).filter(Boolean)])], [products]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = models.filter(({ product: p }) => {
      if (env !== 'all' && p.env !== env) return false;
      if (tier !== 'all' && String(p.tier) !== tier) return false;
      if (overdueOnly && p.scanStatus !== 'overdue') return false;
      if (q && !`${p.name} ${p.owner}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const byName = (a: ProductRowModel, b: ProductRowModel) => a.product.name.localeCompare(b.product.name, undefined, { numeric: true });
    const sign = sort.dir === 'asc' ? 1 : -1;
    // `undefined` = no value (never scanned, no version, no date): such rows go last in BOTH directions.
    const key = (m: ProductRowModel): string | number | undefined => {
      const p = m.product;
      switch (sort.id as SortId) {
        case 'owner':
          return p.owner || undefined;
        case 'env':
          return p.env || undefined;
        case 'version':
          return m.latest?.version;
        case 'risk':
          return m.latest ? p.risk : undefined;
        case 'scan':
          return p.lastPublishedAt ?? undefined;
        case 'nextDue':
          return p.nextDue ?? undefined;
        case 'status':
          return STATUS_RANK[p.scanStatus] ?? 9;
        default:
          return p.name;
      }
    };
    const compare = (x: string | number, y: string | number): number => {
      if (typeof x === 'number' && typeof y === 'number') return x - y;
      if (sort.id === 'version') return compareVersions(String(x), String(y));
      return String(x).localeCompare(String(y), sort.id === 'owner' ? 'he' : undefined, { numeric: true });
    };
    return rows.sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      if (ka === undefined && kb !== undefined) return 1;
      if (kb === undefined && ka !== undefined) return -1;
      const c = ka === undefined || kb === undefined ? 0 : compare(ka, kb) * sign;
      return c || byName(a, b);
    });
  }, [models, query, env, tier, overdueOnly, sort]);

  const filtered = query.trim() !== '' || env !== 'all' || tier !== 'all' || overdueOnly;
  const clearFilters = () => {
    setQuery('');
    setEnv('all');
    setTier('all');
    setOverdueOnly(false);
  };

  const fail = (e: unknown) => toast.error(t(messageKeyOf(e)));

  const onDelete = async (p: ProductSummary) => {
    const ok = await confirm({
      title: t('scr.products-registry.delete.title', { name: isolate(p.name) }),
      message: [t('scr.products-registry.delete.body'), { list: [t('scr.products-registry.delete.l1'), t('scr.products-registry.delete.l2')] }],
      danger: true,
      confirmLabel: t('scr.products-registry.delete.confirm'),
      cancelLabel: t('common.cancel'),
    });
    if (!ok) return;
    try {
      await productActions.remove(p.id);
      toast.success(t('scr.products-registry.toast.deleted', { name: isolate(p.name) }));
    } catch (e) {
      fail(e);
    }
  };

  // Editing needs the e-mail, which only the product detail has (live): load it first, then open the form.
  const onEdit = async (p: ProductSummary) => {
    try {
      setEditor({ product: p, initial: await productActions.loadInput(p.id) });
    } catch (e) {
      fail(e);
    }
  };

  const actions: ProductActions = { canWrite, isAdmin, onEdit: (p) => void onEdit(p), onDelete: (p) => void onDelete(p) };

  const columns: TableColumn<ProductRowModel>[] = [
    {
      id: 'name',
      header: t('scr.products-registry.col.product'),
      sortable: true,
      cell: ({ product: p }) => (
        <div className="flex min-w-0 flex-col">
          <AppLink to={timelineHref(p.id)} className="kit-focus w-fit max-w-full truncate rounded-sm font-semibold text-heading hover:text-accent">
            <bdi dir="ltr">{p.name}</bdi>
          </AppLink>
          {/* Narrow screens drop the owner column: the owner moves under the name */}
          <span className="truncate text-xs text-muted lg:hidden">{p.owner}</span>
        </div>
      ),
    },
    { id: 'owner', header: t('scr.products-registry.col.owner'), sortable: true, className: 'max-lg:hidden', cell: ({ product: p }) => <span className="block max-w-48 truncate text-muted">{p.owner || '—'}</span> },
    { id: 'env', header: t('scr.products-registry.col.env'), sortable: true, className: 'max-md:hidden', cell: ({ product: p }) => (p.env ? <EnvChip env={p.env} /> : <span className="text-subtle">—</span>) },
    {
      id: 'version',
      header: t('scr.products-registry.col.version'),
      sortable: true,
      firstDir: 'desc',
      cell: ({ latest }) =>
        latest ? (
          <span className="flex items-center gap-2">
            <span className="mono-pill">v{latest.version}</span>
            <VersionStatusBadge status={latest.status} />
          </span>
        ) : (
          <Badge tone="neutral" icon="minus">
            {t('scr.products-registry.card.noVersions')}
          </Badge>
        ),
    },
    { id: 'risk', header: t('scr.products-registry.col.risk'), sortable: true, firstDir: 'desc', cell: ({ product: p, latest }) => (latest ? <RiskTierBadge tier={p.tier} score={p.risk} /> : <span className="text-subtle" aria-label={t('scr.products-registry.card.noRisk')}>—</span>) },
    {
      id: 'scan',
      header: t('scr.products-registry.col.lastScan'),
      sortable: true,
      className: 'max-md:hidden',
      cell: ({ product: p }) =>
        p.lastPublishedAt ? (
          <span className="text-muted" title={date(p.lastPublishedAt)}>
            {relDay(p.lastPublishedAt)}
          </span>
        ) : (
          <span className="text-subtle">{t('scr.products-registry.card.neverScanned')}</span>
        ),
    },
    {
      id: 'nextDue',
      header: t('scr.products-registry.col.nextDue'),
      sortable: true,
      className: 'max-xl:hidden',
      cell: ({ product: p }) => {
        const next = p.nextDue;
        return next ? <span className="tabular-nums text-muted">{date(next)}</span> : <span className="text-subtle">—</span>;
      },
    },
    { id: 'status', header: t('scr.products-registry.col.status'), sortable: true, cell: ({ product: p }) => <ScanStatusChip status={p.scanStatus} /> },
    {
      id: 'actions',
      header: <span className="sr-only">{t('scr.products-registry.col.actions')}</span>,
      align: 'end',
      className: 'w-14',
      cell: ({ product: p }) => <ProductMenu product={p} actions={actions} />,
    },
  ];

  /** Resolves with field errors of the server (the form stays open), or closes the form on success. Other failures toast. */
  const save = async (values: ProductInput): Promise<ProductErrors | void> => {
    const editing = editor?.product ?? null;
    try {
      if (editing) {
        await productActions.update(editing.id, values);
        toast.success(t('scr.products-registry.toast.updated', { name: isolate(values.name) }));
      } else {
        const created = await productActions.create(values);
        toast.success(t('scr.products-registry.toast.created', { name: isolate(created.name) }), { action: { label: t('scr.products-registry.toast.open'), onClick: () => void navigate(timelineHref(created.id)) } });
      }
      setEditor(null);
    } catch (e) {
      const fields = isApiError(e) ? productErrorsFromApi(e, !editing) : null;
      if (fields) return fields;
      fail(e);
    }
  };

  // In the onboarding empty state the empty-state CTA is the one primary action, so the header button is hidden.
  const newButton = canWrite && products.length > 0 && !forcedEmpty ? (
    <Button variant="primary" iconStart={<KitIcon name="plus" size={16} />} onClick={() => setEditor({ product: null })}>
      {t('scr.products-registry.new')}
    </Button>
  ) : undefined;

  return (
    <PageLayout width="wide" description={t('scr.products-registry.description')} actions={newButton}>
      <StateGate
        status={status}
        error={error}
        isEmpty={products.length === 0}
        skeleton={<RegistrySkeleton />}
        emptySlot={<Onboarding canWrite={canWrite} onNew={() => setEditor({ product: null })} />}
        onRetry={() => (mode === 'live' ? refetch() : void navigate(0))}
      >
        <div className="flex flex-col gap-4">
          <div role="search" aria-label={t('scr.products-registry.toolbar')} className="flex flex-wrap items-center gap-3">
            <div className="w-80"><SearchField aria-label={t('scr.products-registry.search')} placeholder={t('scr.products-registry.search')} value={query} onValueChange={setQuery} focusHotkey="/" /></div>
            <div className="w-40">
              <Select
                aria-label={t('scr.products-registry.filter.env')}
                value={env}
                onValueChange={setEnv}
                options={[{ value: 'all', label: t('scr.products-registry.filter.envAll') }, ...envOptions.map((e) => ({ value: e, label: (SUGGESTED_ENVS as readonly string[]).includes(e) ? t(`scr.products-registry.env.${e as (typeof SUGGESTED_ENVS)[number]}`) : e }))]}
              />
            </div>
            <div className="w-40">
              <Select
                aria-label={t('scr.products-registry.filter.tier')}
                value={tier}
                onValueChange={(v) => setTier(v as typeof tier)}
                options={[
                  { value: 'all', label: t('scr.products-registry.filter.tierAll') },
                  ...(['4', '3', '2', '1'] as const).map((k) => ({ value: k, label: t(`kit.data.tier.${k}`) })),
                ]}
              />
            </div>
            <ChipFilter pressed={overdueOnly} onPressedChange={setOverdueOnly} label={t('scr.products-registry.filter.overdue')} count={overdueCount} tone="critical" />
            <div className="ms-auto flex items-center gap-3">
              {view === 'grid' && (
                <div className="w-48">
                  <Select
                    aria-label={t('scr.products-registry.sort.label')}
                    value={(GRID_SORTS as readonly string[]).includes(sort.id) ? sort.id : 'risk'}
                    onValueChange={(v) => setSort({ id: v, dir: FIRST_DIR[v as SortId] })}
                    options={GRID_SORTS.map((s) => ({ value: s, label: t(`scr.products-registry.sort.${s === 'scan' ? 'lastScan' : s}`) }))}
                  />
                </div>
              )}
              <SegmentedControl
                aria-label={t('scr.products-registry.view.label')}
                value={view}
                onValueChange={setView}
                options={[
                  { value: 'grid', label: <span className="sr-only">{t('scr.products-registry.view.grid')}</span>, icon: <LocalIcon name="grid" size={16} />, 'aria-label': t('scr.products-registry.view.grid') },
                  { value: 'list', label: <span className="sr-only">{t('scr.products-registry.view.list')}</span>, icon: <LocalIcon name="list" size={16} />, 'aria-label': t('scr.products-registry.view.list') },
                ]}
              />
            </div>
          </div>

          <p aria-live="polite" className="flex items-center gap-3 text-sm text-muted">
            <span>{tp('scr.products-registry.count', visible.length, { total: n(models.length) })}</span>
            {filtered && (
              <button type="button" onClick={clearFilters} className="kit-focus rounded-sm font-medium text-accent underline underline-offset-2 hover:text-accent-hover">
                {t('scr.products-registry.filter.clear')}
              </button>
            )}
          </p>

          {visible.length === 0 ? (
            <Card>
              <EmptyState
                icon="search-empty"
                title={t('scr.products-registry.noResults.title')}
                hint={t('scr.products-registry.noResults.hint')}
                actions={
                  <Button variant="secondary" onClick={clearFilters}>
                    {t('scr.products-registry.filter.clear')}
                  </Button>
                }
              />
            </Card>
          ) : view === 'grid' ? (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-4" aria-label={t('scr.products-registry.gridLabel')}>
              {visible.map((m) => (
                <li key={m.product.id} className="flex">
                  <ProductCard model={m} actions={actions} />
                </li>
              ))}
            </ul>
          ) : (
            <Card flush bodyClassName="pt-0 overflow-hidden rounded-lg">
              <Table data={visible} columns={columns} getRowId={(m) => m.product.id} caption={t('scr.products-registry.tableLabel')} sort={sort} onSortChange={setSort} />
            </Card>
          )}
        </div>
      </StateGate>
      <ProductFormDrawer product={editor?.product ?? null} {...(editor?.initial ? { initial: editor.initial } : {})} open={editor !== null} otherNames={products.filter((p) => p.id !== editor?.product?.id).map((p) => p.name)} onClose={() => setEditor(null)} onSave={save} />
    </PageLayout>
  );
}
