import { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { Banner, CategoryBadge, EmptyState, SeverityBadge } from '../../kit/data';
import { Button, ChipGroup, IconButton, SearchField, Select, Switch } from '../../kit/forms';
import { Tooltip, confirm, toast } from '../../kit/overlays';
import { CATEGORIES, TODAY, type Severity } from '../../mocks';
import { FULL_TEMPLATES, type FullTemplate } from '../../mocks/ext-governance-admin';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { GIcon } from '../governance/_parts/common/GIcon';
import { ManageTable, TableSkeleton, type MColumn } from '../governance/_parts/common/ManageTable';
import { LtrTitle, NoResults, PersonCell, ResultsBar, Toolbar } from '../governance/_parts/common/bits';
import { useFmt } from '../governance/_parts/common/format';
import { useOpenParam, usePagedSorted, useRetry } from '../governance/_parts/common/hooks';
import { AdminGate } from './_parts/AdminGate';
import { TemplateDrawer } from './_parts/TemplateDrawer';
import type { TemplateDraft } from './_parts/templates';

const SEV_RANK: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
const SORTERS = {
  name: (x: FullTemplate) => x.name,
  category: (x: FullTemplate) => x.category,
  severity: (x: FullTemplate) => SEV_RANK[x.severity],
  title: (x: FullTemplate) => x.title.toLowerCase(),
  active: (x: FullTemplate) => (x.active ? 1 : 0),
  created: (x: FullTemplate) => x.createdAt,
};
const CURRENT_USER = 'דנה כהן';

export function Templates() {
  return (
    <AdminGate>
      <TemplatesKeyed />
    </AdminGate>
  );
}

function TemplatesKeyed() {
  const { state } = useScreenState();
  return <TemplatesScreen key={state} />;
}

function TemplatesScreen() {
  const { t, n } = useI18n();
  const { state } = useScreenState();
  const fmt = useFmt();
  const retry = useRetry();
  const openParam = useOpenParam();

  const [items, setItems] = useState<readonly FullTemplate[]>(() => (state === 'empty' ? [] : FULL_TEMPLATES));
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState<string[]>([]);
  const [drawer, setDrawer] = useState<{ open: boolean; session: number; editingId: string | null }>(() => {
    const target = openParam === 'new' ? { editingId: null } : openParam && FULL_TEMPLATES.some((x) => x.id === openParam) ? { editingId: openParam } : null;
    return { open: !!target, session: 1, editingId: target?.editingId ?? null };
  });

  const editing = drawer.editingId ? (items.find((x) => x.id === drawer.editingId) ?? null) : null;
  const q = query.trim().toLowerCase();
  const counts = useMemo(() => ({ active: items.filter((x) => x.active).length, inactive: items.filter((x) => !x.active).length }), [items]);
  const filtered = useMemo(
    () =>
      items.filter(
        (x) => (category === 'all' || x.category === category) && (!status.includes('active') || x.active) && (!status.includes('inactive') || !x.active) && (!q || `${x.name} ${x.title}`.toLowerCase().includes(q)),
      ),
    [items, category, status, q],
  );
  const filterKey = `${q}|${category}|${status.join(',')}`;
  const paged = usePagedSorted(filtered, SORTERS, 25, filterKey, { id: 'created', dir: 'desc' });
  const clear = () => {
    setQuery('');
    setCategory('all');
    setStatus([]);
  };

  const openNew = () => setDrawer((d) => ({ open: true, session: d.session + 1, editingId: null }));
  const openEdit = (id: string) => setDrawer((d) => ({ open: true, session: d.session + 1, editingId: id }));

  const toggle = (item: FullTemplate, next: boolean) => {
    setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, active: next } : x)));
    toast.success(next ? t('scr.admin-templates.toast.enabled', { name: item.name }) : t('scr.admin-templates.toast.disabled', { name: item.name }));
  };

  const remove = async (item: FullTemplate) => {
    const ok = await confirm({ title: t('scr.admin-templates.delete.title', { name: item.name }), message: t('scr.admin-templates.delete.body'), danger: true, confirmLabel: t('scr.ga.delete') });
    if (!ok) return;
    setItems((prev) => prev.filter((x) => x.id !== item.id));
    toast.success(t('scr.admin-templates.toast.deleted'));
  };

  const duplicate = (item: FullTemplate) => {
    let name = t('scr.admin-templates.copyName', { name: item.name });
    for (let i = 2; items.some((x) => x.name === name); i += 1) name = t('scr.admin-templates.copyNameN', { name: item.name, n: i });
    const id = `tpl-${String(items.length + 20)}`;
    setItems((prev) => [...prev, { ...item, id, name, active: false, createdAt: TODAY, createdBy: CURRENT_USER }]);
    toast.success(t('scr.admin-templates.toast.duplicated'));
    setDrawer((d) => ({ open: true, session: d.session + 1, editingId: id }));
  };

  const save = (draft: TemplateDraft, editingId: string | null) => {
    if (editingId) {
      setItems((prev) => prev.map((x) => (x.id === editingId ? { ...x, ...draft, name: draft.name.trim(), title: draft.title.trim() } : x)));
      toast.success(t('scr.admin-templates.toast.updated'));
    } else {
      setItems((prev) => [...prev, { ...draft, name: draft.name.trim(), title: draft.title.trim(), id: `tpl-${String(prev.length + 20)}`, createdAt: TODAY, createdBy: CURRENT_USER }]);
      toast.success(t('scr.admin-templates.toast.created'));
    }
    setDrawer((d) => ({ ...d, open: false }));
  };

  const columns: MColumn<FullTemplate>[] = [
    {
      id: 'name',
      header: t('scr.admin-templates.col.name'),
      sortable: true,
      className: 'w-[30%] max-w-0 min-w-56',
      cell: (x) => (
        <button type="button" onClick={() => openEdit(x.id)} className="kit-focus flex min-w-0 items-center gap-2 rounded-sm text-start [--kit-radius:var(--radius-sm)] hover:underline" aria-label={t('scr.admin-templates.editLabel', { name: x.name })}>
          <span aria-hidden="true" className={x.active ? 'text-accent' : 'text-dimmed'}>
            ★
          </span>
          <span className="truncate text-md font-medium text-heading" title={x.name}>
            <bdi dir="auto">{x.name}</bdi>
          </span>
        </button>
      ),
    },
    { id: 'category', header: t('scr.admin-templates.col.category'), sortable: true, className: 'w-24', cell: (x) => <CategoryBadge code={x.category} /> },
    { id: 'severity', header: t('scr.admin-templates.col.severity'), sortable: true, className: 'w-28', cell: (x) => <SeverityBadge severity={x.severity} /> },
    { id: 'title', header: t('scr.admin-templates.col.title'), sortable: true, className: 'w-[26%] max-w-0 min-w-48', cell: (x) => <LtrTitle className="text-md">{x.title}</LtrTitle> },
    {
      id: 'active',
      header: t('scr.admin-templates.col.active'),
      sortable: true,
      className: 'w-24',
      cell: (x) => <Switch aria-label={t('scr.admin-templates.toggleLabel', { name: x.name })} checked={x.active} onCheckedChange={(v) => toggle(x, v)} />,
    },
    { id: 'created', header: t('scr.admin-templates.col.created'), sortable: true, className: 'w-44', cell: (x) => <PersonCell name={x.createdBy} sub={fmt.date(x.createdAt)} /> },
    {
      id: 'actions',
      header: t('scr.ga.details'),
      srOnlyHeader: true,
      align: 'end',
      className: 'w-32',
      cell: (x) => (
        <span className="flex justify-end gap-1">
          <Tooltip content={t('scr.ga.edit')}>
            <IconButton size="sm" aria-label={t('scr.admin-templates.editLabel', { name: x.name })} onClick={() => openEdit(x.id)}>
              <GIcon name="edit" size={16} />
            </IconButton>
          </Tooltip>
          <Tooltip content={t('scr.ga.duplicate')}>
            <IconButton size="sm" aria-label={t('scr.admin-templates.duplicateLabel', { name: x.name })} onClick={() => duplicate(x)}>
              <GIcon name="copy" size={16} />
            </IconButton>
          </Tooltip>
          <Tooltip content={t('scr.ga.delete')}>
            <IconButton size="sm" aria-label={t('scr.admin-templates.deleteLabel', { name: x.name })} onClick={() => void remove(x)}>
              <GIcon name="trash" size={16} />
            </IconButton>
          </Tooltip>
        </span>
      ),
    },
  ];

  return (
    <PageLayout
      width="wide"
      description={t('scr.admin-templates.description')}
      meta={state === 'default' ? <span className="tabular-nums">{t('scr.admin-templates.meta', { active: n(counts.active), total: n(items.length) })}</span> : undefined}
      actions={
        <Button variant="primary" iconStart={<GIcon name="plus" size={16} />} onClick={openNew}>
          {t('scr.admin-templates.new')}
        </Button>
      }
    >
      <StateGate onRetry={retry} empty={false} skeleton={<TableSkeleton rows={7} cols={6} label={t('scr.state.loading')} />}>
        <div className="flex flex-col gap-4">
          <Banner tone="info" title={t('scr.admin-templates.visibility.title')}>
            {t('scr.admin-templates.visibility.body')}
          </Banner>
          {items.length === 0 ? (
            <div data-testid="state-empty" className="rounded-lg border border-hairline bg-surface">
              <EmptyState
                icon="file"
                title={t('scr.admin-templates.empty.title')}
                hint={t('scr.admin-templates.empty.hint')}
                actions={
                  <Button variant="primary" iconStart={<GIcon name="plus" size={16} />} onClick={openNew}>
                    {t('scr.admin-templates.new')}
                  </Button>
                }
              />
            </div>
          ) : (
            <>
              <Toolbar>
                <div className="w-80 max-w-full">
                  <SearchField aria-label={t('scr.admin-templates.filter.search')} placeholder={t('scr.admin-templates.filter.searchPlaceholder')} value={query} onValueChange={setQuery} focusHotkey="/" />
                </div>
                <div className="w-44">
                  <Select
                    aria-label={t('scr.admin-templates.filter.category')}
                    value={category}
                    onValueChange={setCategory}
                    options={[{ value: 'all', label: t('scr.admin-templates.filter.allCategories') }, ...CATEGORIES.map((c) => ({ value: c, label: c }))]}
                  />
                </div>
                <ChipGroup
                  aria-label={t('scr.admin-templates.filter.status')}
                  options={[
                    { value: 'active', label: t('scr.ga.status.active'), count: counts.active, tone: 'low' },
                    { value: 'inactive', label: t('scr.ga.status.inactive'), count: counts.inactive },
                  ]}
                  value={status}
                  onValueChange={setStatus}
                />
                <div className="ms-auto">
                  <ResultsBar count={filtered.length} total={items.length} onClear={filterKey !== '|all|' ? clear : undefined} />
                </div>
              </Toolbar>
              <ManageTable
                rows={paged.rows}
                columns={columns}
                getRowId={(x) => x.id}
                caption={t('scr.admin-templates.caption')}
                sort={paged.sort}
                onSort={paged.toggleSort}
                isDimmed={(x) => !x.active}
                isActive={(x) => drawer.open && drawer.editingId === x.id}
                empty={<NoResults onClear={clear} />}
              />
            </>
          )}
        </div>
      </StateGate>
      <TemplateDrawer open={drawer.open} session={drawer.session} onOpenChange={(open) => setDrawer((d) => ({ ...d, open }))} template={editing} all={items} onSave={save} />
    </PageLayout>
  );
}

