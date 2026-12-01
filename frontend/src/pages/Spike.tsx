import { isTypingTarget } from '../kit/shared/isTypingTarget';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createColumnHelper,
  createSortedRowModel,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  type Row,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { SeverityBadge, StateBadge } from '../components/Badges';
import { SEV_BAR } from '../components/badgeClasses';
import { useI18n } from '../i18n';
import { generateFindings, SEVERITY_RANK, type Finding, type Severity } from '../lib/syntheticFindings';

/*
 * Phase 0 framework spike: 3,000 findings, TanStack Table (sorting + selection) + TanStack Virtual,
 * sticky header, optional severity groups, detail pane, J/K keyboard navigation.
 */

performance.mark('spike:module-start');
const DATA: Finding[] = generateFindings(3000);
performance.mark('spike:data-ready');

const features = tableFeatures({
  rowSortingFeature,
  rowSelectionFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
});
const helper = createColumnHelper<typeof features, Finding>();
const columns = helper.columns([
  helper.display({ id: 'select', enableSorting: false }),
  helper.accessor((row) => SEVERITY_RANK[row.sev], { id: 'sev', sortFn: 'basic' }),
  helper.accessor('id', { id: 'id', sortFn: 'alphanumeric' }),
  helper.accessor('title', { id: 'title', sortFn: 'alphanumeric' }),
  helper.accessor('owner', { id: 'owner', sortFn: 'alphanumeric' }),
]);

const COLS = 'grid grid-cols-[40px_92px_92px_minmax(0,1fr)_92px] items-center gap-x-2 ps-3 pe-3';
const GROUP_H = 32;

type Item = { kind: 'group'; sev: Severity; count: number } | { kind: 'row'; row: Row<typeof features, Finding> };

declare global {
  interface Window {
    __spike?: { ready: boolean; renderMs: number; dataMs: number; items: number };
  }
}

function SortHeader({ label, sorted, onClick, disabled }: { label: string; sorted: false | 'asc' | 'desc'; onClick?: ((e: unknown) => void) | undefined; disabled: boolean }) {
  const arrow = sorted === 'asc' ? '▲' : sorted === 'desc' ? '▼' : '';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-8 items-center gap-1 rounded-sm text-start text-xs font-semibold text-muted enabled:hover:text-heading"
    >
      {label}
      <span aria-hidden="true" className="text-[10px]">
        {arrow}
      </span>
    </button>
  );
}

export function Spike() {
  const { t, tp, n, lang } = useI18n();
  const renderStart = useRef(performance.now());
  const [grouped, setGrouped] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const table = useTable({ features, columns, data: DATA, getRowId: (r) => r.id });
  const sorting = table.state.sorting;
  const selection = table.state.rowSelection;
  const selectedCount = Object.keys(selection).length;

  // Sorting and grouping change in the same event so no intermediate "grouped but unsorted" render exists.
  const toggleGrouped = (on: boolean) => {
    setGrouped(on);
    if (on) table.setSorting([{ id: 'sev', desc: false }]);
  };

  const rows = table.getRowModel().rows;
  const items = useMemo<Item[]>(() => {
    if (!grouped) return rows.map((row) => ({ kind: 'row', row }));
    const counts = new Map<Severity, number>();
    for (const r of rows) counts.set(r.original.sev, (counts.get(r.original.sev) ?? 0) + 1);
    const out: Item[] = [];
    let last: Severity | null = null;
    for (const row of rows) {
      if (row.original.sev !== last) {
        last = row.original.sev;
        out.push({ kind: 'group', sev: last, count: counts.get(last) ?? 0 });
      }
      out.push({ kind: 'row', row });
    }
    return out;
  }, [rows, grouped]);

  // Row height comes from the density token (--row-h), re-read when the density attribute changes.
  const [rowH, setRowH] = useState(56);
  useEffect(() => {
    const read = () => setRowH(parseInt(getComputedStyle(document.documentElement).getPropertyValue('--row-h'), 10) || 56);
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-density'] });
    return () => mo.disconnect();
  }, []);

  // React Compiler lint flags useVirtualizer (returns unmemoizable functions). Known/expected: the component is
  // simply not auto-memoized, which is fine for this screen. DX note recorded in .plan/ui-upgrade/spike-react.md.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (items[i]?.kind === 'group' ? GROUP_H : rowH),
    getItemKey: (i) => {
      const it = items[i];
      return it ? (it.kind === 'group' ? `g-${it.sev}-${i}` : it.row.id) : i;
    },
    overscan: 8,
    paddingStart: 0,
  });
  useEffect(() => {
    virtualizer.measure();
  }, [rowH, grouped, virtualizer]);

  // Performance marks for the Playwright harness.
  useEffect(() => {
    const id = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        window.__spike = {
          ready: true,
          renderMs: performance.now() - renderStart.current,
          dataMs: performance.measure('spike:data', 'spike:module-start', 'spike:data-ready').duration,
          items: items.length,
        };
      }),
    );
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selectedCount > 0 && selectedCount < DATA.length;
  }, [selectedCount]);

  const rowIndexes = useMemo(() => items.flatMap((it, i) => (it.kind === 'row' ? [i] : [])), [items]);
  const move = useCallback(
    (delta: 1 | -1) => {
      const cur = activeId ? items.findIndex((it) => it.kind === 'row' && it.row.id === activeId) : -1;
      const pos = cur < 0 ? (delta === 1 ? -1 : rowIndexes.length) : rowIndexes.indexOf(cur);
      const nextIdx = rowIndexes[Math.max(0, Math.min(rowIndexes.length - 1, pos + delta))];
      const it = nextIdx === undefined ? undefined : items[nextIdx];
      if (nextIdx === undefined || it?.kind !== 'row') return;
      setActiveId(it.row.id);
      virtualizer.scrollToIndex(nextIdx, { align: 'auto' });
    },
    [activeId, items, rowIndexes, virtualizer],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'j' || k === 'arrowdown') {
        e.preventDefault();
        move(1);
      } else if (k === 'k' || k === 'arrowup') {
        e.preventDefault();
        move(-1);
      } else if (k === 'x' && activeId) {
        table.getRow(activeId).toggleSelected();
      } else if (k === 'escape') {
        setActiveId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move, activeId, table]);

  const active = activeId ? DATA.find((f) => f.id === activeId) : undefined;
  const sortOf = (id: string): false | 'asc' | 'desc' => {
    const s = sorting.find((x) => x.id === id);
    return s ? (s.desc ? 'desc' : 'asc') : false;
  };
  const sortHandler = (id: string) => (grouped ? undefined : () => table.getColumn(id)?.toggleSorting(sortOf(id) === 'asc'));

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4" data-testid="spike">
      <div className="flex flex-wrap items-center gap-4">
        <h2 className="text-xl font-semibold text-heading">{t('findings.title')}</h2>
        <span className="text-md text-muted" data-testid="spike-count">
          {tp('findings.count', DATA.length)}
          {selectedCount > 0 && <> · {tp('findings.selected', selectedCount)}</>}
        </span>
        <label className="flex items-center gap-2 text-md text-ink">
          <input type="checkbox" className="size-4 accent-accent" checked={grouped} onChange={(e) => toggleGrouped(e.target.checked)} />
          {t('findings.groupBySeverity')}
        </label>
        <span className="ms-auto text-sm text-muted">
          <kbd className="mono-pill">J</kbd> <kbd className="mono-pill">K</kbd> {t('findings.keyboardHint').replace(/^J\/K\s*/, '')}
        </span>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(520px,5fr)_minmax(0,6fr)] gap-4">
        <div
          ref={scrollRef}
          role="table"
          tabIndex={0}
          aria-label={t('findings.title')}
          aria-rowcount={items.length + 1}
          aria-keyshortcuts="j k x"
          data-testid="spike-scroll"
          className="relative min-h-0 overflow-auto rounded-lg border border-hairline bg-surface"
        >
          <div role="rowgroup" className="sticky top-0 z-sticky border-b border-hairline bg-surface">
            <div role="row" aria-rowindex={1} className={`${COLS} h-9`}>
              <div role="columnheader">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  className="size-4 accent-accent"
                  aria-label={t('common.selectAll')}
                  checked={table.getIsAllRowsSelected()}
                  onChange={table.getToggleAllRowsSelectedHandler()}
                />
              </div>
              <div role="columnheader">
                <SortHeader label={t('findings.col.severity')} sorted={sortOf('sev')} onClick={sortHandler('sev')} disabled={grouped} />
              </div>
              <div role="columnheader">
                <SortHeader label={t('findings.col.id')} sorted={sortOf('id')} onClick={sortHandler('id')} disabled={grouped} />
              </div>
              <div role="columnheader">
                <SortHeader label={t('findings.col.title')} sorted={sortOf('title')} onClick={sortHandler('title')} disabled={grouped} />
              </div>
              <div role="columnheader">
                <SortHeader label={t('findings.col.owner')} sorted={sortOf('owner')} onClick={sortHandler('owner')} disabled={grouped} />
              </div>
            </div>
          </div>
          <div role="rowgroup" className="relative" style={{ blockSize: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((v) => {
              const it = items[v.index];
              if (!it) return null;
              if (it.kind === 'group') {
                return (
                  <div
                    key={v.key}
                    role="row"
                    aria-rowindex={v.index + 2}
                    className="absolute inset-x-0 top-0 flex items-center gap-2 border-b border-hairline bg-sunken ps-3"
                    style={{ blockSize: v.size, transform: `translateY(${v.start}px)` }}
                  >
                    <div role="rowheader" aria-colspan={5} className="flex items-center gap-2">
                      <SeverityBadge severity={it.sev} />
                      <span className="text-sm text-muted">{n(it.count)}</span>
                    </div>
                  </div>
                );
              }
              const f = it.row.original;
              const isActive = f.id === activeId;
              return (
                <div
                  key={v.key}
                  role="row"
                  aria-rowindex={v.index + 2}
                  aria-current={isActive ? 'true' : undefined}
                  data-testid="spike-row"
                  onClick={() => setActiveId(f.id)}
                  className={`${COLS} absolute inset-x-0 top-0 cursor-default border-b border-hairline ${
                    isActive ? 'bg-selected' : it.row.getIsSelected() ? 'bg-accent-tint' : 'hover:bg-hover'
                  }`}
                  style={{ blockSize: v.size, transform: `translateY(${v.start}px)` }}
                >
                  <span aria-hidden="true" className={`absolute inset-y-0 start-0 w-[3px] ${SEV_BAR[f.sev]}`} />
                  <div role="cell">
                    <input
                      type="checkbox"
                      className="size-4 accent-accent"
                      aria-label={`${t('common.selectRow')} ${f.id}`}
                      checked={it.row.getIsSelected()}
                      onClick={(e) => e.stopPropagation()}
                      onChange={it.row.getToggleSelectedHandler()}
                    />
                  </div>
                  <div role="cell">
                    <SeverityBadge severity={f.sev} />
                  </div>
                  <div role="cell">
                    <span className="mono-pill">{f.id}</span>
                  </div>
                  <div role="cell" className="flex min-w-0 flex-col compact:flex-row compact:items-center compact:gap-2">
                    <div className="flex min-w-0">
                      <bdi dir="auto" className={`${f.state ? 'line-clamp-1' : 'line-clamp-2 compact:line-clamp-1'} min-w-0 break-words text-ink`}>
                        {f.title}
                      </bdi>
                    </div>
                    {f.state && (
                      <div>
                        <StateBadge state={f.state} />
                      </div>
                    )}
                  </div>
                  <div role="cell" className="truncate text-sm text-muted">
                    {f.owner}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <section aria-label={t('findings.detail.description')} className="min-h-0 overflow-auto rounded-lg border border-hairline bg-surface p-6" data-testid="spike-detail">
          {active ? (
            <article className="mx-auto flex max-w-2xl flex-col gap-5">
              <header className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mono-pill">{active.id}</span>
                  <SeverityBadge severity={active.sev} />
                  {active.state && <StateBadge state={active.state} />}
                  <span className="text-sm text-muted">
                    {active.owner} · {active.priority}
                  </span>
                </div>
                <h3 className="text-2xl font-semibold text-heading">
                  <bdi dir="auto">{active.title}</bdi>
                </h3>
              </header>
              <section>
                <h4 className="mb-1 text-md font-semibold text-heading">{t('findings.detail.description')}</h4>
                <p className="reading text-ink" lang="he" dir="auto">
                  {active.desc}
                </p>
              </section>
              <section>
                <h4 className="mb-1 text-md font-semibold text-heading">{t('findings.detail.impact')}</h4>
                <p className="reading text-ink" lang="he" dir="auto">
                  {active.impact}
                </p>
              </section>
              <section>
                <h4 className="mb-1 text-md font-semibold text-heading">{t('findings.detail.recommendations')}</h4>
                <ul className="reading ms-5 list-disc text-ink" lang="he">
                  {active.recs.map((r, i) => (
                    <li key={i} dir="auto">{r}</li>
                  ))}
                </ul>
              </section>
              <section>
                <h4 className="mb-2 text-md font-semibold text-heading">{t('findings.detail.technical')}</h4>
                <div className="flex flex-col items-start gap-1.5">
                  {active.technical.map((x, i) => (
                    <span key={i} className="mono-pill">
                      {x}
                    </span>
                  ))}
                </div>
              </section>
            </article>
          ) : (
            <p className="text-lg text-muted" lang={lang}>
              {t('findings.noSelection')}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
