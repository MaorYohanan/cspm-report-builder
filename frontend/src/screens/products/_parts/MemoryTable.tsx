import { useI18n } from '../../../i18n';
import { Checkbox, IconButton } from '../../../kit/forms';
import { KitIcon } from '../../../kit/forms/icons';
import { Icon } from '../../../kit/layout';
import { DropdownMenu, type MenuEntry } from '../../../kit/overlays';
import { cx } from '../../../kit/shared/cx';
import type { MemoryEntry } from '../../../mocks';
import { memoryTitle } from '../../../mocks/ext-products';
import { MoreIcon } from './common';
import type { MemoryActions } from './MemoryDrawer';
import { SOURCE_KEY } from './helpers';
import { KindBadge, StatusChips } from './memoryUi';

interface Props {
  rows: MemoryEntry[];
  selected: ReadonlySet<string>;
  onSelectedChange: (ids: ReadonlySet<string>) => void;
  onOpen: (e: MemoryEntry) => void;
  actions: MemoryActions;
  caption: string;
}

/** Native semantic table (selectable rows, row menu): the memory list is short, so no virtualization is needed. */
export function MemoryTable({ rows, selected, onSelectedChange, onOpen, actions, caption }: Props) {
  const { t, date } = useI18n();
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const someSelected = rows.some((r) => selected.has(r.id)) && !allSelected;
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    onSelectedChange(next);
  };
  const menu = (e: MemoryEntry): MenuEntry[] => [
    { id: 'open', label: t('scr.product-memory.action.details'), icon: <Icon name="info" width={16} height={16} />, onSelect: () => onOpen(e) },
    ...(actions.canWrite
      ? ([
          { id: 'edit', label: t('scr.product-memory.action.edit'), icon: <Icon name="edit" width={16} height={16} />, onSelect: () => actions.onEdit(e) },
          ...(e.looseMatch ? [{ id: 'review', label: t('scr.product-memory.action.review'), icon: <Icon name="check-circle" width={16} height={16} />, onSelect: () => actions.onReview(e) }] : []),
          { id: 'sep', type: 'separator' },
          { id: 'remove', label: t('scr.product-memory.action.remove'), icon: <KitIcon name="trash" size={16} />, destructive: true, onSelect: () => actions.onRemove(e) },
        ] as MenuEntry[])
      : []),
  ];
  const th = 'px-3 py-2 text-start text-xs font-semibold text-muted';
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[880px] table-fixed border-collapse text-md">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-hairline bg-sunken">
            {actions.canWrite && (
              <th scope="col" className="w-12 ps-4">
                <Checkbox
                  aria-label={t('common.selectAll')}
                  checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                  onCheckedChange={(on) => onSelectedChange(on ? new Set(rows.map((r) => r.id)) : new Set())}
                />
              </th>
            )}
            <th scope="col" className={cx(th, 'w-[34%]')}>
              {t('scr.product-memory.col.entry')}
            </th>
            <th scope="col" className={cx(th, 'w-40')}>
              {t('scr.product-memory.col.kind')}
            </th>
            <th scope="col" className={th}>
              {t('scr.product-memory.col.reason')}
            </th>
            <th scope="col" className={cx(th, 'w-36')}>
              {t('scr.product-memory.col.status')}
            </th>
            <th scope="col" className={cx(th, 'w-32')}>
              {t('scr.product-memory.col.lastSeen')}
            </th>
            <th scope="col" className="w-12 pe-3">
              <span className="sr-only">{t('scr.product-memory.col.actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => {
            const dimmed = e.status === 'tempConsumed';
            const title = memoryTitle(e);
            return (
              <tr key={e.id} data-testid={`memory-row-${e.id}`} aria-selected={selected.has(e.id)} className={cx('border-b border-hairline align-top last:border-b-0', selected.has(e.id) ? 'bg-accent-tint' : 'hover:bg-hover')}>
                {actions.canWrite && (
                  <td className="ps-4 pt-[calc(var(--pad-block)+4px)]">
                    <Checkbox aria-label={t('scr.product-memory.selectRow', { title })} checked={selected.has(e.id)} onCheckedChange={(on) => toggle(e.id, on)} />
                  </td>
                )}
                <td className="px-3 py-[var(--pad-block)]">
                  <button type="button" onClick={() => onOpen(e)} className="kit-focus block w-full rounded-sm text-start" aria-label={t('scr.product-memory.openEntry', { title })}>
                    <span dir="auto" className={cx('line-clamp-2 font-semibold', dimmed ? 'text-dimmed' : 'text-heading')}>
                      {title}
                    </span>
                  </button>
                  <p className="mt-1 flex items-center gap-2 text-xs text-muted">
                    <span className="mono-pill shrink-0">
                      <bdi dir="ltr">{e.subscription}</bdi>
                    </span>
                    <bdi dir="ltr" className="truncate font-mono" title={e.ruleKey}>
                      {e.ruleKey}
                    </bdi>
                  </p>
                </td>
                <td className="px-3 py-[var(--pad-block)]">
                  <div className="flex flex-col items-start gap-1">
                    <KindBadge source={e.source} />
                    <span className="text-xs text-muted">{t(SOURCE_KEY[e.source])}</span>
                  </div>
                </td>
                <td className="px-3 py-[var(--pad-block)]">
                  <p dir="auto" className={cx('line-clamp-2 text-md', dimmed ? 'text-dimmed' : 'text-ink')}>
                    {e.reason || t('scr.product-memory.noReason')}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {t('scr.product-memory.createdBy', { by: e.createdBy, date: date(e.createdAt) })}
                  </p>
                </td>
                <td className="px-3 py-[var(--pad-block)]">
                  <StatusChips entry={e} stacked />
                </td>
                <td className="px-3 py-[var(--pad-block)] whitespace-nowrap text-muted">{e.lastSeen ? date(e.lastSeen) : t('scr.product-memory.never')}</td>
                <td className="pe-3 pt-[calc(var(--pad-block)-2px)] text-end">
                  <DropdownMenu
                    align="end"
                    aria-label={t('scr.product-memory.menuFor', { title })}
                    trigger={
                      <IconButton size="sm" aria-label={t('scr.product-memory.menuFor', { title })}>
                        <MoreIcon />
                      </IconButton>
                    }
                    items={menu(e)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
