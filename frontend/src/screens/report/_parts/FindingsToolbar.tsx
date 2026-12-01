import type { ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { Button, Checkbox, ChipGroup, Field, Kbd, SearchField, Select, SplitButton, type ChipOption } from '../../../kit/forms';
import { DropdownMenu, Popover, type MenuEntry } from '../../../kit/overlays';
import { Icon } from '../../../kit/layout';
import { CATEGORIES, SEVERITIES, type Category, type Severity } from '../../../mocks';
import { LIcon } from './icons';
import { PAGE_SIZES, activeFilterGroups, type Filters, type FindingView } from './model';

export interface FindingsToolbarProps {
  filters: Filters;
  onChange: (next: Filters) => void;
  /** Reset every filter (search included); the page size is kept. */
  onClear: () => void;
  severityCounts: Record<Severity, number>;
  categoryCounts: Record<Category, number>;
  owners: string[];
  canWrite: boolean;
  onAdd: () => void;
  onImport: () => void;
  viewMenu: readonly MenuEntry[];
  overflowMenu: readonly MenuEntry[];
}

const VIEWS: readonly FindingView[] = ['all', 'hidden', 'acknowledged', 'excluded'];

/** Category codes are identifiers: mono, always left-to-right. */
const Code = ({ children }: { children: string }) => (
  <bdi dir="ltr" className="font-mono text-xs">
    {children}
  </bdi>
);

/**
 * The calm toolbar: ONE row (search, Filters popover, View menu, Add split button, overflow menu). It is rendered INSIDE the
 * step header (the header's actions slot), so the header costs no extra height; the removable chips of the active filters
 * are a separate line (`ActiveFilters`) that only exists while a filter is on.
 */
export function FindingsToolbar({ filters, onChange, onClear, severityCounts, categoryCounts, owners, canWrite, onAdd, onImport, viewMenu, overflowMenu }: FindingsToolbarProps) {
  const { t, n } = useI18n();
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  const groups = activeFilterGroups(filters);

  const severityOptions: ChipOption[] = SEVERITIES.map((s) => ({ value: s, label: t(`severity.${s}`), count: severityCounts[s], tone: s }));
  const categoryOptions: ChipOption[] = CATEGORIES.filter((c) => categoryCounts[c] > 0 || filters.categories.includes(c)).map((c) => ({
    value: c,
    label: <Code>{c}</Code>,
    count: categoryCounts[c],
  }));
  const viewLabel = (v: FindingView) => t(`scr.report-findings.view.${v}`);

  return (
      <div role="search" aria-label={t('scr.report-findings.filter.label')} data-testid="findings-toolbar" className="flex min-w-0 flex-1 flex-nowrap items-center gap-3">
        <div className="max-w-md min-w-48 flex-1">
          <SearchField
            aria-label={t('scr.report-findings.filter.search')}
            placeholder={t('scr.report-findings.filter.search')}
            value={filters.query}
            onValueChange={(query) => set({ query })}
            focusHotkey="/"
            shortcutHint={<Kbd>/</Kbd>}
            wrapperClassName="w-full"
          />
        </div>

        <Popover
          label={t('scr.report-findings.filter.label')}
          title={t('scr.report-findings.toolbar.filters')}
          align="start"
          showClose
          className="max-h-[min(80vh,640px)] w-[26rem] overflow-y-auto"
          trigger={
            <Button variant="secondary" iconStart={<LIcon name="funnel" size={16} />}>
              {t('scr.report-findings.toolbar.filters')}
              {groups > 0 && <span className="grid min-w-5 place-items-center rounded-pill bg-accent px-1 text-xs font-semibold text-on-accent tabular-nums">{n(groups)}</span>}
            </Button>
          }
        >
          <div className="flex flex-col gap-4" data-testid="filters-popover">
            <section className="flex flex-col gap-2">
              <h4 className="text-sm font-medium text-heading">{t('scr.report-findings.toolbar.section.severity')}</h4>
              <ChipGroup aria-label={t('scr.report-findings.filter.severityGroup')} options={severityOptions} value={filters.severities} onValueChange={(v) => set({ severities: v as Severity[] })} />
            </section>
            <section className="flex flex-col gap-2">
              <h4 className="text-sm font-medium text-heading">{t('scr.report-findings.toolbar.section.category')}</h4>
              <ChipGroup aria-label={t('scr.report-findings.filter.categoryGroup')} options={categoryOptions} value={filters.categories} onValueChange={(v) => set({ categories: v as Category[] })} />
            </section>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('scr.report-findings.filter.owner')}>
                <Select
                  value={filters.owner || 'all'}
                  onValueChange={(v) => set({ owner: v === 'all' ? '' : v })}
                  options={[{ value: 'all', label: t('scr.report-findings.filter.ownerAll') }, ...owners.map((o) => ({ value: o, label: o }))]}
                />
              </Field>
              <Field label={t('scr.report-findings.filter.view')}>
                <Select value={filters.view} onValueChange={(v) => set({ view: v as FindingView })} options={VIEWS.map((v) => ({ value: v, label: viewLabel(v), description: t(`scr.report-findings.view.${v}Hint`) }))} />
              </Field>
            </div>
            <Checkbox checked={filters.loose} onCheckedChange={(loose) => set({ loose })} label={t('scr.report-findings.filter.loose')} description={t('scr.report-findings.filter.looseHint')} />
            <div className="flex items-end justify-between gap-3 border-t border-hairline pt-3">
              <Field label={t('scr.report-findings.filter.pageSize')} className="w-40">
                <Select
                  value={String(filters.pageSize)}
                  onValueChange={(v) => set({ pageSize: Number(v) })}
                  options={PAGE_SIZES.map((s) => ({ value: String(s), label: s === 0 ? t('scr.report-findings.filter.pageSizeAll') : n(s) }))}
                />
              </Field>
              <Button variant="ghost" disabled={groups === 0 && !filters.query} onClick={onClear}>
                {t('scr.report-findings.toolbar.clearAll')}
              </Button>
            </div>
          </div>
        </Popover>

        <DropdownMenu
          align="start"
          aria-label={t('scr.report-findings.toolbar.view')}
          items={viewMenu}
          trigger={
            <Button variant="secondary" iconStart={<Icon name="sliders" width={16} height={16} />}>
              {t('scr.report-findings.toolbar.view')}
            </Button>
          }
        />

        <div className="ms-auto flex shrink-0 items-center gap-3">
          {canWrite && (
            <SplitButton
              variant="primary"
              label={t('scr.report-findings.filter.add')}
              menuLabel={t('scr.report-findings.toolbar.addMore')}
              iconStart={<Icon name="plus" width={16} height={16} />}
              onClick={onAdd}
              items={[
                { id: 'manual', label: t('scr.report-findings.toolbar.addManual'), icon: <Icon name="plus" width={16} height={16} />, onSelect: onAdd },
                { id: 'wiz', label: t('scr.report-findings.menu.import'), icon: <LIcon name="upload" size={16} />, onSelect: onImport },
              ]}
            />
          )}
          {canWrite && (
            <DropdownMenu
              align="end"
              aria-label={t('scr.report-findings.filter.menu')}
              items={overflowMenu}
              trigger={
                <Button variant="ghost" aria-label={t('scr.report-findings.filter.menu')} className="px-2">
                  <LIcon name="dots" size={18} strokeWidth={3.4} />
                </Button>
              }
            />
          )}
        </div>
      </div>

  );
}

/** The slim line of removable chips under the header while a filter is on (nothing at all otherwise). */
export function ActiveFilters({ filters, onChange, onClear }: Pick<FindingsToolbarProps, 'filters' | 'onChange' | 'onClear'>) {
  const { t } = useI18n();
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  const groups = activeFilterGroups(filters);
  const viewLabel = (v: FindingView) => t(`scr.report-findings.view.${v}`);
  return (
    <>
      {groups > 0 && (
        <div role="group" aria-label={t('scr.report-findings.toolbar.active')} data-testid="active-filters" className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          {filters.severities.length > 0 && (
            <FilterChip name={t('scr.report-findings.toolbar.section.severity')} onRemove={() => set({ severities: [] })}>
              {SEVERITIES.filter((s) => filters.severities.includes(s))
                .map((s) => t(`severity.${s}`))
                .join(', ')}
            </FilterChip>
          )}
          {filters.categories.length > 0 && (
            <FilterChip name={t('scr.report-findings.toolbar.section.category')} onRemove={() => set({ categories: [] })}>
              <Code>{CATEGORIES.filter((c) => filters.categories.includes(c)).join(', ')}</Code>
            </FilterChip>
          )}
          {filters.owner && (
            <FilterChip name={t('scr.report-findings.filter.owner')} onRemove={() => set({ owner: '' })}>
              {filters.owner}
            </FilterChip>
          )}
          {filters.view !== 'all' && (
            <FilterChip name={t('scr.report-findings.filter.view')} onRemove={() => set({ view: 'all' })}>
              {viewLabel(filters.view)}
            </FilterChip>
          )}
          {filters.loose && <FilterChip name={t('scr.report-findings.filter.loose')} onRemove={() => set({ loose: false })} />}
          <button type="button" onClick={onClear} className="kit-focus ms-1 rounded-sm px-1 text-sm font-medium text-accent underline underline-offset-2 hover:text-accent-hover">
            {t('scr.report-findings.filter.clear')}
          </button>
        </div>
      )}
    </>
  );
}

/** Removable filter chip: "Severity: Critical, High (x)". The whole chip is a label; only the x is a control. */
function FilterChip({ name, children, onRemove }: { name: string; children?: ReactNode; onRemove: () => void }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-pill border border-hairline bg-sunken ps-3 pe-1 text-sm text-ink">
      <span className="font-medium text-heading">{name}</span>
      {children !== undefined && <span className="text-muted">{children}</span>}
      <button
        type="button"
        onClick={onRemove}
        aria-label={t('scr.report-findings.toolbar.remove', { name })}
        className="kit-focus grid size-6 shrink-0 cursor-pointer place-items-center rounded-pill text-muted [--kit-radius:var(--radius-pill)] hover:bg-hover hover:text-ink"
      >
        <Icon name="x" width={12} height={12} />
      </button>
    </span>
  );
}
