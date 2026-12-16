import { useMemo, useState } from 'react';
import { useDataMode } from '../../api/dataMode';
import type { FilterRuleLive } from '../../api/domain';
import { messageKeyOf } from '../../api/errorMessages';
import { isApiError } from '../../api/errors';
import { useFilterRules } from '../../data';
import { useI18n, type MessageKey } from '../../i18n';
import { Badge, Banner, Card, EmptyState } from '../../kit/data';
import { Button, ChipGroup, IconButton, SearchField, Select, Switch } from '../../kit/forms';
import { Tooltip, confirm, toast } from '../../kit/overlays';
import { FILTER_RULES, RULE_TYPES, type FilterRule, type StoredRuleType } from '../../mocks';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { RuleDrawer } from './_parts/RuleDrawer';
import { GIcon } from './_parts/common/GIcon';
import { ManageTable, TableSkeleton, type MColumn } from './_parts/common/ManageTable';
import { NoResults, ResultsBar, Toolbar, ViewerNote } from './_parts/common/bits';
import { useFmt } from './_parts/common/format';
import { useOpenParam, usePagedSorted, useRetry } from './_parts/common/hooks';
import { isLegacyPath, ruleProblem, secondKeyOf, secondValuesOf, type RuleDraft } from './_parts/rules';

const TYPE_ORDER: readonly StoredRuleType[] = [...RULE_TYPES, 'path'];
const SORTERS = {
  type: (r: FilterRule) => TYPE_ORDER.indexOf(r.type),
  pattern: (r: FilterRule) => r.pattern.toLowerCase(),
  created: (r: FilterRule) => r.createdAt,
  active: (r: FilterRule) => (r.active ? 1 : 0),
};

export function FilterRules() {
  const { state } = useScreenState();
  return <FilterRulesScreen key={state} />;
}

function PairLine({ label, value, method }: { label: string; value: string; method?: string }) {
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="w-[4.5rem] shrink-0 text-xs text-muted">{label}</span>
      {method && <span className="shrink-0 text-xs text-muted">{method}</span>}
      <Pill value={value} />
    </span>
  );
}

function Pill({ value, className }: { value: string; className?: string }) {
  return (
    <span className={`mono-pill min-w-0 max-w-full truncate ${className ?? ''}`} title={value}>
      <bdi dir="ltr">{value}</bdi>
    </span>
  );
}

function FilterRulesScreen() {
  const { t, n } = useI18n();
  const { state, canWrite } = useScreenState();
  const fmt = useFmt();
  const retry = useRetry();
  const openParam = useOpenParam();
  const live = useDataMode() === 'live';
  const source = useFilterRules();
  const { actions } = source;

  const rules = useMemo<readonly FilterRuleLive[]>(() => source.data ?? [], [source.data]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [status, setStatus] = useState<string[]>([]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // `?open=` deep links are a review-phase feature (mock mode): in live mode the rules arrive after the first render and the role after /api/me.
  const [drawer, setDrawer] = useState<{ open: boolean; session: number; editingId: string | null }>(() => {
    if (live) return { open: false, session: 1, editingId: null };
    const target = openParam === 'new' ? { editingId: null } : openParam && FILTER_RULES.some((r) => r.id === openParam) ? { editingId: openParam } : null;
    return { open: !!target && canWrite, session: 1, editingId: target?.editingId ?? null };
  });

  const editing = drawer.editingId ? (rules.find((r) => r.id === drawer.editingId) ?? null) : null;
  const q = query.trim().toLowerCase();
  // Needs attention: a regex the scans will skip, or (live) a stored pair that is not `{title, <second>}` JSON.
  const problemIds = useMemo(() => new Set(rules.filter((r) => ruleProblem(r) !== null || r.malformed === true).map((r) => r.id)), [rules]);
  const counts = useMemo(() => ({ active: rules.filter((r) => r.active).length, inactive: rules.filter((r) => !r.active).length, attention: problemIds.size }), [rules, problemIds]);
  const hasLegacy = useMemo(() => rules.some((r) => isLegacyPath(r.type)), [rules]);

  const filtered = useMemo(
    () =>
      rules.filter((r) => {
        if (typeFilter !== 'all' && r.type !== typeFilter) return false;
        if (status.includes('active') && !r.active) return false;
        if (status.includes('inactive') && r.active) return false;
        if (status.includes('attention') && !problemIds.has(r.id)) return false;
        return !q || `${r.pattern} ${secondValuesOf(r).map((s) => s.value).join(' ')}`.toLowerCase().includes(q);
      }),
    [rules, typeFilter, status, q, problemIds],
  );
  const filterKey = `${q}|${typeFilter}|${status.join(',')}`;
  const hasFilters = filterKey !== '|all|';
  const paged = usePagedSorted(filtered, SORTERS, 25, filterKey, { id: 'created', dir: 'desc' });
  const clear = () => {
    setQuery('');
    setTypeFilter('all');
    setStatus([]);
  };

  const typeLabel = (type: StoredRuleType) => t(`scr.gov-filter-rules.type.${type}` as MessageKey);
  const openNew = () => setDrawer((d) => ({ open: true, session: d.session + 1, editingId: null }));
  const openEdit = (id: string) => setDrawer((d) => ({ open: true, session: d.session + 1, editingId: id }));

  /** A write that failed and is not about a form field: say why (by error KIND, never the server's sentence); a vanished rule means the list is stale. */
  const writeFailed = (e: unknown) => {
    toast.error(t(messageKeyOf(e)));
    if (isApiError(e) && e.kind === 'notFound') source.refetch();
  };
  /** Switching a rule ON was refused because its regex is invalid or unsafe (the server re-validates on every toggle). */
  const toggleFailed = (e: unknown) => {
    if (isApiError(e) && e.code === 'regex_unsafe') toast.error(t('scr.gov-filter-rules.toast.refused', { count: n(1) }), { description: t('scr.gov-filter-rules.toast.refusedHint') });
    else writeFailed(e);
  };

  /** Single toggle: the hook flips the switch at once (live) and rolls it back when the server refuses (an unsafe regex cannot be switched on). */
  const setActive = async (rule: FilterRuleLive, next: boolean) => {
    try {
      await actions.setActive(rule.id, next);
      toast.success(next ? t('scr.gov-filter-rules.toast.enabled', { count: n(1) }) : t('scr.gov-filter-rules.toast.disabled', { count: n(1) }));
    } catch (e) {
      toggleFailed(e);
    }
  };

  const remove = async (rule: FilterRuleLive) => {
    const ok = await confirm({
      title: t('scr.gov-filter-rules.delete.title'),
      message: [t('scr.gov-filter-rules.delete.body'), rule.pattern],
      danger: true,
      confirmLabel: t('scr.ga.delete'),
    });
    if (!ok) return;
    try {
      await actions.remove(rule.id);
    } catch (e) {
      writeFailed(e);
      return;
    }
    setSelected((s) => {
      const next = new Set(s);
      next.delete(rule.id);
      return next;
    });
    toast.success(t('scr.gov-filter-rules.toast.deleted'));
  };

  /** Create / update. Rejects: the drawer shows the field error, the duplicate banner or a toast, and stays open. */
  const save = async (draft: RuleDraft, editingId: string | null): Promise<void> => {
    if (editingId) await actions.update(editingId, draft);
    else await actions.create(draft);
    toast.success(editingId ? t('scr.gov-filter-rules.toast.updated') : t('scr.gov-filter-rules.toast.created'));
    setDrawer((d) => ({ ...d, open: false }));
  };

  /** The 409 offered the identical, disabled rule: switch it on instead of creating a second one. */
  const enableExisting = async (id: string): Promise<void> => {
    try {
      await actions.setActive(id, true);
    } catch (e) {
      toggleFailed(e);
      return;
    }
    setDrawer((d) => ({ ...d, open: false }));
    toast.success(t('scr.gov-filter-rules.toast.enabledExisting'));
  };

  /**
   * Bulk toggle through the throttled queue (one PUT at a time; the 30-writes-per-minute limit is shared app-wide). Rules already in the
   * wanted state are skipped. Refused rules and, after a stop (429 ...), the ones not yet reached stay selected so the user can try again.
   */
  const bulk = async (next: boolean) => {
    if (bulkBusy) return;
    const ids = rules.filter((r) => selected.has(r.id) && r.active !== next).map((r) => r.id);
    if (ids.length === 0) {
      setSelected(new Set());
      return;
    }
    setBulkBusy(true);
    try {
      const out = await actions.setActiveMany(ids, next);
      if (out.done.length > 0) toast.success(next ? t('scr.gov-filter-rules.toast.enabled', { count: n(out.done.length) }) : t('scr.gov-filter-rules.toast.disabled', { count: n(out.done.length) }));
      const refused = out.failed.filter((f) => f.error !== out.stopped);
      if (refused.length > 0) toast.error(t('scr.gov-filter-rules.live.bulk.failed', { count: n(refused.length) }), { description: t(messageKeyOf(refused[0]?.error)) });
      if (out.stopped) {
        const reason = t(messageKeyOf(out.stopped));
        toast.error(t('scr.gov-filter-rules.live.bulk.stopped', { done: n(out.done.length), total: n(ids.length) }), {
          description: out.stopped.kind === 'rateLimit' ? `${reason} ${t('scr.gov-filter-rules.live.bulk.stoppedHint')}` : reason,
        });
      }
      setSelected(new Set([...out.failed.map((f) => f.item), ...out.remaining]));
    } catch (e) {
      writeFailed(e);
    } finally {
      setBulkBusy(false);
    }
  };

  const columns: MColumn<FilterRuleLive>[] = [
    {
      id: 'type',
      header: t('scr.gov-filter-rules.col.type'),
      sortable: true,
      className: 'w-44',
      cell: (r) => (
        <div className="flex flex-col items-start gap-1">
          <Badge tone="neutral">{typeLabel(r.type)}</Badge>
          <span className="text-sm text-muted">{t(`scr.gov-filter-rules.op.${r.operator}` as MessageKey)}</span>
        </div>
      ),
    },
    {
      id: 'pattern',
      header: t('scr.gov-filter-rules.col.pattern'),
      sortable: true,
      className: 'max-w-0 min-w-64',
      cell: (r) => {
        const second = r.malformed ? null : secondKeyOf(r.type);
        const problem = ruleProblem(r);
        return (
          <div className="flex min-w-0 flex-col gap-1.5">
            {second ? (
              <>
                <PairLine label={t('scr.gov-filter-rules.short.title')} value={r.pattern} />
                {secondValuesOf(r).map((s, i, all) => (
                  <PairLine
                    key={i}
                    label={i === 0 ? t(`scr.gov-filter-rules.short.${second}` as MessageKey) : ''}
                    value={s.value}
                    {...(all.length > 1 || s.operator !== r.operator ? { method: t(`scr.gov-filter-rules.op.${s.operator}` as MessageKey) } : {})}
                  />
                ))}
              </>
            ) : (
              <span className="flex min-w-0">
                <Pill value={r.pattern} />
              </span>
            )}
            {problem && (
              <span className="flex flex-wrap items-center gap-1.5">
                <Badge tone="danger" icon="alert-triangle">
                  {t('scr.gov-filter-rules.skipped')}
                </Badge>
              </span>
            )}
            {r.malformed && (
              <span className="flex flex-col items-start gap-1" data-testid="rule-malformed">
                <Badge tone="danger" icon="alert-triangle">
                  {t('scr.gov-filter-rules.live.malformed')}
                </Badge>
                <span className="text-xs text-muted">{t('scr.gov-filter-rules.live.malformedHint')}</span>
              </span>
            )}
          </div>
        );
      },
    },
    { id: 'created', header: t('scr.gov-filter-rules.col.created'), sortable: true, className: 'w-44', cell: (r) => <span className="text-md tabular-nums">{fmt.date(r.createdAt)}</span> },
    {
      id: 'active',
      header: t('scr.gov-filter-rules.col.active'),
      sortable: true,
      className: 'w-24',
      cell: (r) => (
        <Switch
          aria-label={t('scr.gov-filter-rules.toggleLabel', { pattern: r.pattern })}
          checked={r.active}
          disabled={!canWrite}
          onCheckedChange={(v) => void setActive(r, v)}
        />
      ),
    },
    ...(canWrite
      ? [
          {
            id: 'actions',
            header: t('scr.ga.details'),
            srOnlyHeader: true,
            align: 'end' as const,
            className: 'w-24',
            cell: (r: FilterRuleLive) => (
              <span className="flex justify-end gap-1">
                <Tooltip content={t('scr.ga.edit')}>
                  <IconButton size="sm" aria-label={t('scr.gov-filter-rules.editLabel', { pattern: r.pattern })} onClick={() => openEdit(r.id)}>
                    <GIcon name="edit" size={16} />
                  </IconButton>
                </Tooltip>
                <Tooltip content={t('scr.ga.delete')}>
                  <IconButton size="sm" aria-label={t('scr.gov-filter-rules.deleteLabel', { pattern: r.pattern })} onClick={() => void remove(r)}>
                    <GIcon name="trash" size={16} />
                  </IconButton>
                </Tooltip>
              </span>
            ),
          },
        ]
      : []),
  ];

  const meta = (
    <>
      <Badge tone="success" dot>
        {t('scr.gov-filter-rules.meta.active', { active: n(counts.active), total: n(rules.length) })}
      </Badge>
      {counts.attention > 0 && (
        <Badge tone="danger" icon="alert-triangle">
          {t('scr.gov-filter-rules.meta.attention', { count: n(counts.attention) })}
        </Badge>
      )}
    </>
  );

  return (
    <PageLayout
      width="wide"
      description={t('scr.gov-filter-rules.description')}
      meta={state === 'default' || state === 'readonly' ? meta : undefined}
      actions={
        canWrite ? (
          <Button variant="primary" iconStart={<GIcon name="plus" size={16} />} onClick={openNew}>
            {t('scr.gov-filter-rules.new')}
          </Button>
        ) : undefined
      }
    >
      <StateGate
        status={source.status}
        error={source.error}
        onRetry={() => {
          retry();
          source.refetch();
        }}
        empty={false}
        skeleton={<TableSkeleton rows={7} cols={6} label={t('scr.state.loading')} />}
      >
        <div className="flex flex-col gap-4">
          {!canWrite && state !== 'readonly' && <ViewerNote />}
          <Banner tone="info" title={t('scr.gov-filter-rules.how.title')}>
            <p>{t('scr.gov-filter-rules.how.body')}</p>
            <p className="mt-1.5">{t('scr.gov-filter-rules.how.byId')}</p>
          </Banner>

          {rules.length === 0 ? (
            <div data-testid="state-empty" className="rounded-lg border border-hairline bg-surface">
              <EmptyState
                icon="sliders"
                title={t('scr.gov-filter-rules.empty.title')}
                hint={t('scr.gov-filter-rules.empty.hint')}
                actions={
                  canWrite ? (
                    <Button variant="primary" iconStart={<GIcon name="plus" size={16} />} onClick={openNew}>
                      {t('scr.gov-filter-rules.new')}
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <>
              <Toolbar>
                <div className="w-80 max-w-full">
                  <SearchField aria-label={t('scr.gov-filter-rules.filter.search')} placeholder={t('scr.gov-filter-rules.filter.searchPlaceholder')} value={query} onValueChange={setQuery} focusHotkey="/" />
                </div>
                <div className="w-56">
                  <Select
                    aria-label={t('scr.gov-filter-rules.filter.type')}
                    value={typeFilter}
                    onValueChange={setTypeFilter}
                    options={[{ value: 'all', label: t('scr.gov-filter-rules.filter.allTypes') }, ...(hasLegacy ? TYPE_ORDER : RULE_TYPES).map((v) => ({ value: v, label: typeLabel(v) }))]}
                  />
                </div>
                <ChipGroup
                  aria-label={t('scr.gov-filter-rules.filter.status')}
                  options={[
                    { value: 'active', label: t('scr.ga.status.active'), count: counts.active, tone: 'low' },
                    { value: 'inactive', label: t('scr.ga.status.inactive'), count: counts.inactive },
                    ...(counts.attention > 0 ? [{ value: 'attention', label: t('scr.gov-filter-rules.filter.attention'), count: counts.attention, tone: 'critical' as const }] : []),
                  ]}
                  value={status}
                  onValueChange={setStatus}
                />
                {!(canWrite && selected.size > 0) && (
                  <div className="ms-auto">
                    <ResultsBar count={filtered.length} total={rules.length} onClear={hasFilters ? clear : undefined} />
                  </div>
                )}
              </Toolbar>

              {canWrite && selected.size > 0 ? (
                <div role="region" aria-label={t('scr.gov-filter-rules.bulk.label')} className="flex flex-wrap items-center gap-3 rounded-md border border-accent bg-accent-tint px-4 py-2">
                  <span className="text-md font-semibold text-heading tabular-nums">{t('scr.gov-filter-rules.bulk.selected', { count: n(selected.size) })}</span>
                  <Button size="sm" variant="secondary" disabled={bulkBusy} onClick={() => void bulk(true)}>
                    {t('scr.gov-filter-rules.bulk.enable')}
                  </Button>
                  <Button size="sm" variant="secondary" disabled={bulkBusy} onClick={() => void bulk(false)}>
                    {t('scr.gov-filter-rules.bulk.disable')}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={bulkBusy} onClick={() => setSelected(new Set())}>
                    {t('scr.gov-filter-rules.bulk.clear')}
                  </Button>
                </div>
              ) : null}

              <ManageTable
                rows={paged.rows}
                columns={columns}
                getRowId={(r) => r.id}
                caption={t('scr.gov-filter-rules.caption')}
                selectable={canWrite}
                selected={selected}
                onSelectedChange={setSelected}
                getRowLabel={(r) => t('scr.gov-filter-rules.selectLabel', { pattern: r.pattern })}
                sort={paged.sort}
                onSort={paged.toggleSort}
                isDimmed={(r) => !r.active}
                isActive={(r) => drawer.open && drawer.editingId === r.id}
                empty={<NoResults onClear={clear} />}
              />
            </>
          )}

          <Card tone="sunken" className="border-dashed" title={t('scr.gov-filter-rules.presets.title')} actions={<Badge tone="accent">{t('scr.gov-filter-rules.presets.soon')}</Badge>}>
            <p className="max-w-3xl text-md text-muted">{t('scr.gov-filter-rules.presets.body')}</p>
          </Card>
        </div>
      </StateGate>

      {canWrite && <RuleDrawer open={drawer.open} session={drawer.session} onOpenChange={(open) => setDrawer((d) => ({ ...d, open }))} rule={editing} rules={rules} onSave={save} onEnableExisting={enableExisting} />}
    </PageLayout>
  );
}

