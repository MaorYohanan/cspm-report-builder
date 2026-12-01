import { useI18n } from '../../../i18n';
import { Badge, EmptyState, Pagination } from '../../../kit/data';
import { Button, Checkbox, IconButton, KitIcon, SearchField, Select } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { Tooltip } from '../../../kit/overlays';
import { PRODUCT_BY_ID, type LibraryFile, type LibraryKind } from '../../../mocks';
import { formatBytes } from '../../report/_parts-import/shared/format';
import { KindIcon } from '../../report/_parts-import/shared/KindIcon';
import { KIND_KEY, PAGE_SIZE, WARN_DAYS, type PaneView } from './constants';

/** Countdown to the automatic deletion of a generated output: neutral, warning under 7 days. */
export function DaysLeftBadge({ days }: { days: number }) {
  const { tp } = useI18n();
  const urgent = days < WARN_DAYS;
  return (
    <Badge tone={urgent ? 'warning' : 'neutral'} icon={urgent ? 'alert-triangle' : 'clock'}>
      {tp('scr.library.daysLeft', days)}
    </Badge>
  );
}

interface FilesPaneProps {
  origin: LibraryFile['origin'];
  files: readonly LibraryFile[];
  kinds: readonly LibraryKind[];
  view: PaneView;
  onViewChange: (patch: Partial<PaneView>) => void;
  canWrite: boolean;
  onLoad: (f: LibraryFile) => void;
  onDownload: (f: LibraryFile) => void;
  onDelete: (f: LibraryFile) => void;
  onBulkDelete: (ids: readonly string[]) => void;
}

/** One table of the library (saved states or generated outputs): search, type filter, bulk select, paging, row actions. */
export function FilesPane({ origin, files, kinds, view, onViewChange, canWrite, onLoad, onDownload, onDelete, onBulkDelete }: FilesPaneProps) {
  const { t, n, lang, date } = useI18n();
  const q = view.query.trim().toLowerCase();
  const filtered = [...files]
    .filter((f) => (view.type === 'all' || f.kind === view.type) && (q === '' || `${f.name} ${PRODUCT_BY_ID.get(f.productId ?? '')?.name ?? ''}`.toLowerCase().includes(q)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(view.page, pageCount);
  const slice = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const selectedHere = slice.filter((f) => view.selected.has(f.id));
  const allOn = slice.length > 0 && selectedHere.length === slice.length;
  const selectedAll = files.filter((f) => view.selected.has(f.id));
  const isOutputs = origin === 'generated';

  const toggle = (id: string, on: boolean) => {
    const next = new Set(view.selected);
    if (on) next.add(id);
    else next.delete(id);
    onViewChange({ selected: next });
  };
  const toggleAll = (on: boolean) => {
    const next = new Set(view.selected);
    for (const f of slice) {
      if (on) next.add(f.id);
      else next.delete(f.id);
    }
    onViewChange({ selected: next });
  };

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center gap-3 pb-3">
        <div className="w-72">
          <SearchField
            aria-label={t('scr.library.search')}
            placeholder={t('scr.library.searchPlaceholder')}
            value={view.query}
            onValueChange={(v) => onViewChange({ query: v, page: 1 })}
            onClear={() => onViewChange({ query: '', page: 1 })}
          />
        </div>
        <div className="w-44">
          <Select
            aria-label={t('scr.library.typeFilter')}
            value={view.type}
            onValueChange={(v) => onViewChange({ type: v, page: 1 })}
            options={[{ value: 'all', label: t('scr.library.type.all') }, ...kinds.map((k) => ({ value: k, label: t(KIND_KEY[k]) }))]}
          />
        </div>
        <span className="ms-auto text-sm text-muted tabular-nums">{t('scr.library.count', { shown: n(filtered.length), total: n(files.length) })}</span>
      </div>

      {selectedAll.length > 0 && (
        <div role="region" aria-label={t('scr.library.bulk.label')} className="mb-3 flex items-center gap-3 rounded-md border border-accent bg-accent-tint px-4 py-2">
          <span className="text-md font-semibold text-heading" aria-live="polite">
            {t('scr.library.bulk.selected', { count: n(selectedAll.length) })}
          </span>
          <Button size="sm" variant="danger" disabled={!canWrite} iconStart={<Icon name="x" width={14} height={14} />} onClick={() => onBulkDelete(selectedAll.map((f) => f.id))}>
            {t('scr.library.bulk.delete')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onViewChange({ selected: new Set() })}>
            {t('scr.library.bulk.clear')}
          </Button>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-hairline">
          <EmptyState
            icon={files.length === 0 ? 'inbox' : 'search-empty'}
            title={files.length === 0 ? t(isOutputs ? 'scr.library.emptyOutputsTitle' : 'scr.library.emptyStatesTitle') : t('scr.library.noMatchTitle')}
            hint={files.length === 0 ? t(isOutputs ? 'scr.library.emptyOutputsHint' : 'scr.library.emptyStatesHint') : t('scr.library.noMatchHint')}
            actions={files.length > 0 ? <Button onClick={() => onViewChange({ query: '', type: 'all', page: 1 })}>{t('scr.library.clearFilters')}</Button> : undefined}
          />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-hairline">
          <table className="w-full border-collapse text-md">
            <caption className="sr-only">{t(isOutputs ? 'scr.library.tab.outputs' : 'scr.library.tab.states')}</caption>
            <thead>
              <tr className="border-b border-hairline bg-sunken text-xs font-semibold text-muted">
                <th scope="col" className="w-11 px-3 py-2 text-start">
                  <Checkbox aria-label={t('common.selectAll')} checked={allOn ? true : selectedHere.length > 0 ? 'indeterminate' : false} onCheckedChange={toggleAll} />
                </th>
                <th scope="col" className="px-2 py-2 text-start">{t('scr.library.col.name')}</th>
                <th scope="col" className="px-2 py-2 text-start">{t('scr.library.col.product')}</th>
                <th scope="col" className="px-2 py-2 text-start">{t('scr.library.col.date')}</th>
                <th scope="col" className="px-2 py-2 text-end">{t('scr.library.col.size')}</th>
                {isOutputs && <th scope="col" className="px-2 py-2 text-start">{t('scr.library.col.retention')}</th>}
                <th scope="col" className="px-3 py-2 text-end">
                  <span className="sr-only">{t('scr.library.col.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {slice.map((f) => {
                const product = f.productId ? PRODUCT_BY_ID.get(f.productId) : undefined;
                return (
                  <tr key={f.id} data-file-id={f.id} className={view.selected.has(f.id) ? 'border-b border-hairline bg-accent-tint last:border-b-0' : 'border-b border-hairline last:border-b-0 hover:bg-hover'}>
                    <td className="px-3 py-2.5 align-middle">
                      <Checkbox aria-label={t('scr.library.select', { name: f.name })} checked={view.selected.has(f.id)} onCheckedChange={(on) => toggle(f.id, on)} />
                    </td>
                    <td className="min-w-64 px-2 py-2.5 align-middle">
                      <div className="flex items-center gap-3">
                        <KindIcon kind={f.kind} />
                        <div className="min-w-0">
                          <p className="font-mono text-sm font-medium break-words text-ink" dir="ltr">
                            {f.name}
                          </p>
                          <p className="text-xs text-muted">{t(KIND_KEY[f.kind])}{f.version ? ` · v${f.version}` : ''}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-2.5 align-middle whitespace-nowrap text-muted">{product ? <bdi dir="ltr">{product.name}</bdi> : '—'}</td>
                    <td className="px-2 py-2.5 align-middle whitespace-nowrap text-muted tabular-nums">
                      <time dateTime={f.createdAt}>{date(f.createdAt, { dateStyle: 'medium', timeZone: 'Asia/Jerusalem' })}</time>
                    </td>
                    <td className="px-2 py-2.5 text-end align-middle whitespace-nowrap text-muted tabular-nums">
                      <bdi dir="ltr">{formatBytes(f.sizeBytes, lang)}</bdi>
                    </td>
                    {isOutputs && <td className="px-2 py-2.5 align-middle">{f.retentionDaysLeft !== null && <DaysLeftBadge days={f.retentionDaysLeft} />}</td>}
                    <td className="px-3 py-2.5 align-middle">
                      <div className="flex items-center justify-end gap-1">
                        {!isOutputs && (
                          <Button size="sm" variant="secondary" disabled={!canWrite} onClick={() => onLoad(f)} aria-label={t('scr.library.loadAria', { name: f.name })}>
                            {t('scr.library.load')}
                          </Button>
                        )}
                        <Tooltip content={t('scr.library.download')}>
                          <IconButton size="sm" aria-label={t('scr.library.downloadAria', { name: f.name })} onClick={() => onDownload(f)}>
                            <Icon name="download" width={16} height={16} />
                          </IconButton>
                        </Tooltip>
                        <Tooltip content={t('common.delete')}>
                          <IconButton size="sm" disabled={!canWrite} aria-label={t('scr.library.deleteAria', { name: f.name })} onClick={() => onDelete(f)}>
                            <KitIcon name="trash" size={16} className="text-danger" />
                          </IconButton>
                        </Tooltip>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {filtered.length > PAGE_SIZE && <Pagination className="pt-3" page={page} pageCount={pageCount} total={filtered.length} pageSize={PAGE_SIZE} onPageChange={(p) => onViewChange({ page: p })} />}
    </div>
  );
}
