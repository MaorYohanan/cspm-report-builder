import { useMemo, useState } from 'react';
import { useI18n, type MessageKey } from '../../i18n';
import { Badge, Banner, Card, EmptyState } from '../../kit/data';
import { Button, ChipGroup, IconButton, SearchField, Select, Switch } from '../../kit/forms';
import { Tooltip, confirm, toast } from '../../kit/overlays';
import { FILTER_RULES, PRODUCT_BY_ID, RULE_TYPES, TODAY, type FilterRule, type RuleType } from '../../mocks';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { RuleDrawer } from './_parts/RuleDrawer';
import { GIcon } from './_parts/common/GIcon';
import { ManageTable, TableSkeleton, type MColumn } from './_parts/common/ManageTable';
import { NoResults, PersonCell, ResultsBar, Toolbar, ViewerNote } from './_parts/common/bits';
import { useFmt } from './_parts/common/format';
import { useOpenParam, usePagedSorted, useRetry, useTimeouts } from './_parts/common/hooks';
import { ruleFromDraft, ruleProblem, secondKeyOf, secondOf, type RuleDraft } from './_parts/rules';

const SORTERS = {
  type: (r: FilterRule) => RULE_TYPES.indexOf(r.type),
  pattern: (r: FilterRule) => r.pattern.toLowerCase(),
  hits: (r: FilterRule) => r.hits,
  created: (r: FilterRule) => r.createdAt,
  active: (r: FilterRule) => (r.active ? 1 : 0),
};
const CURRENT_USER = 'דנה כהן';

export function FilterRules() {
  const { state } = useScreenState();
  return <FilterRulesScreen key={state} />;
}

function PairLine({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="w-[4.5rem] shrink-0 text-xs text-muted">{label}</span>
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
  const later = useTimeouts();
  const openParam = useOpenParam();

  const [rules, setRules] = useState<readonly FilterRule[]>(() => (state === 'empty' ? [] : FILTER_RULES));
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [status, setStatus] = useState<string[]>([]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [drawer, setDrawer] = useState<{ open: boolean; session: number; editingId: string | null }>(() => {
    const target = openParam === 'new' ? { editingId: null } : openParam && FILTER_RULES.some((r) => r.id === openParam) ? { editingId: openParam } : null;
    return { open: !!target && canWrite, session: 1, editingId: target?.editingId ?? null };
  });

  const editing = drawer.editingId ? (rules.find((r) => r.id === drawer.editingId) ?? null) : null;
  const q = query.trim().toLowerCase();
  const problemIds = useMemo(() => new Set(rules.filter((r) => ruleProblem(r) !== null).map((r) => r.id)), [rules]);
  const counts = useMemo(() => ({ active: rules.filter((r) => r.active).length, inactive: rules.filter((r) => !r.active).length, attention: problemIds.size }), [rules, problemIds]);
  const totalHits = useMemo(() => rules.reduce((sum, r) => sum + (r.active ? r.hits : 0), 0), [rules]);

  const filtered = useMemo(
    () =>
      rules.filter((r) => {
        if (typeFilter !== 'all' && r.type !== typeFilter) return false;
        if (status.includes('active') && !r.active) return false;
        if (status.includes('inactive') && r.active) return false;
        if (status.includes('attention') && !problemIds.has(r.id)) return false;
        return !q || `${r.pattern} ${secondOf(r)} ${r.note}`.toLowerCase().includes(q);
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

  const typeLabel = (type: RuleType) => t(`scr.gov-filter-rules.type.${type}` as MessageKey);
  const openNew = () => setDrawer((d) => ({ open: true, session: d.session + 1, editingId: null }));
  const openEdit = (id: string) => setDrawer((d) => ({ open: true, session: d.session + 1, editingId: id }));

  /** Optimistic toggle: the switch flips at once; the (simulated) server may refuse and the row rolls back. */
  const setActive = (ids: string[], next: boolean) => {
    setRules((prev) => prev.map((r) => (ids.includes(r.id) ? { ...r, active: next } : r)));
    later(() => {
      const refused = next ? rules.filter((r) => ids.includes(r.id) && ruleProblem(r) !== null) : [];
      if (refused.length > 0) {
        const bad = new Set(refused.map((r) => r.id));
        setRules((prev) => prev.map((r) => (bad.has(r.id) ? { ...r, active: false } : r)));
        toast.error(t('scr.gov-filter-rules.toast.refused', { count: n(refused.length) }), { description: t('scr.gov-filter-rules.toast.refusedHint') });
      }
      const done = ids.length - refused.length;
      if (done > 0) toast.success(next ? t('scr.gov-filter-rules.toast.enabled', { count: n(done) }) : t('scr.gov-filter-rules.toast.disabled', { count: n(done) }));
    }, 500);
  };

  const remove = async (rule: FilterRule) => {
    const ok = await confirm({
      title: t('scr.gov-filter-rules.delete.title'),
      message: [t('scr.gov-filter-rules.delete.body'), rule.pattern],
      danger: true,
      confirmLabel: t('scr.ga.delete'),
    });
    if (!ok) return;
    setRules((prev) => prev.filter((r) => r.id !== rule.id));
    setSelected((s) => {
      const next = new Set(s);
      next.delete(rule.id);
      return next;
    });
    toast.success(t('scr.gov-filter-rules.toast.deleted'));
  };

  const save = (draft: RuleDraft, editingId: string | null) => {
    if (editingId) {
      setRules((prev) => prev.map((r) => (r.id === editingId ? ruleFromDraft(draft, r) : r)));
      toast.success(t('scr.gov-filter-rules.toast.updated'));
    } else {
      const id = `rule-${String(rules.length + 100).padStart(3, '0')}`;
      setRules((prev) => [...prev, ruleFromDraft(draft, { id, hits: 0, createdBy: CURRENT_USER, createdAt: TODAY })]);
      toast.success(t('scr.gov-filter-rules.toast.created'));
    }
    setDrawer((d) => ({ ...d, open: false }));
  };

  const enableExisting = (id: string) => {
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, active: true } : r)));
    setDrawer((d) => ({ ...d, open: false }));
    toast.success(t('scr.gov-filter-rules.toast.enabledExisting'));
  };

  const bulk = (next: boolean) => {
    const ids = [...selected];
    setActive(ids, next);
    setSelected(new Set());
  };

  const columns: MColumn<FilterRule>[] = [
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
        const second = secondKeyOf(r.type);
        const problem = ruleProblem(r);
        return (
          <div className="flex min-w-0 flex-col gap-1.5">
            {second ? (
              <>
                <PairLine label={t('scr.gov-filter-rules.short.title')} value={r.pattern} />
                <PairLine label={t(`scr.gov-filter-rules.short.${second}` as MessageKey)} value={secondOf(r)} />
              </>
            ) : (
              <span className="flex min-w-0">
                <Pill value={r.pattern} />
              </span>
            )}
            {(problem || r.scope) && (
              <span className="flex flex-wrap items-center gap-1.5">
                {problem && (
                  <Badge tone="danger" icon="alert-triangle">
                    {t('scr.gov-filter-rules.skipped')}
                  </Badge>
                )}
                {r.scope && <Badge tone="neutral">{t('scr.gov-filter-rules.scope.product', { name: PRODUCT_BY_ID.get(r.scope)?.name ?? r.scope })}</Badge>}
              </span>
            )}
            {r.note && (
              <span className="line-clamp-1 text-xs text-muted" title={r.note}>
                <bdi dir="auto">{r.note}</bdi>
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: 'hits',
      header: t('scr.gov-filter-rules.col.hits'),
      sortable: true,
      align: 'end',
      className: 'w-20',
      cell: (r) => (
        <Tooltip content={t('scr.gov-filter-rules.hitsHint')}>
          <span className={r.hits === 0 ? 'text-dimmed tabular-nums' : 'font-semibold text-heading tabular-nums'}>{n(r.hits)}</span>
        </Tooltip>
      ),
    },
    { id: 'created', header: t('scr.gov-filter-rules.col.created'), sortable: true, className: 'w-44', cell: (r) => <PersonCell name={r.createdBy} sub={fmt.date(r.createdAt)} /> },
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
          onCheckedChange={(v) => setActive([r.id], v)}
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
            cell: (r: FilterRule) => (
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
      <span className="tabular-nums">{t('scr.gov-filter-rules.meta.hits', { count: n(totalHits) })}</span>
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
      <StateGate onRetry={retry} empty={false} skeleton={<TableSkeleton rows={7} cols={6} label={t('scr.state.loading')} />}>
        <div className="flex flex-col gap-4">
          {!canWrite && state !== 'readonly' && <ViewerNote />}
          <Banner tone="info" title={t('scr.gov-filter-rules.how.title')}>
            {t('scr.gov-filter-rules.how.body')}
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
                    options={[{ value: 'all', label: t('scr.gov-filter-rules.filter.allTypes') }, ...RULE_TYPES.map((v) => ({ value: v, label: typeLabel(v) }))]}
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
                  <Button size="sm" variant="secondary" onClick={() => bulk(true)}>
                    {t('scr.gov-filter-rules.bulk.enable')}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => bulk(false)}>
                    {t('scr.gov-filter-rules.bulk.disable')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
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

