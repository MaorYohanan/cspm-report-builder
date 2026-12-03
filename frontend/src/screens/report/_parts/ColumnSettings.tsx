import { useI18n } from '../../../i18n';
import { Button, Checkbox, IconButton, KitIcon } from '../../../kit/forms';
import { Icon } from '../../../kit/layout/Icon';
import { Popover } from '../../../kit/overlays';
import { LOCKED_COLUMNS, shiftColumn, type ColumnId } from './columnPrefs';

export interface ColumnSettingsProps {
  /** Every column, in the current order. */
  order: readonly ColumnId[];
  hidden: ReadonlySet<ColumnId>;
  onOrderChange: (order: ColumnId[]) => void;
  onHiddenChange: (hidden: Set<ColumnId>) => void;
  onReset: () => void;
  /** True when order and visibility already are the defaults (disables Reset). */
  isDefault: boolean;
}

/** The settings icon at the end of the table header: a check list of columns (show / hide) with keyboard-friendly reordering. */
export function ColumnSettings({ order, hidden, onOrderChange, onHiddenChange, onReset, isDefault }: ColumnSettingsProps) {
  const { t } = useI18n();
  const name = (id: ColumnId) => (id === 'priority' ? t('scr.report-findings.col.priority') : t(`findings.col.${id}`));
  const toggle = (id: ColumnId, visible: boolean) => {
    const next = new Set(hidden);
    if (visible) next.delete(id);
    else next.add(id);
    onHiddenChange(next);
  };

  return (
    <Popover
      label={t('scr.report-findings.columns.title')}
      title={t('scr.report-findings.columns.title')}
      align="end"
      showClose
      trigger={
        <IconButton size="sm" aria-label={t('scr.report-findings.columns.settings')} title={t('scr.report-findings.columns.settings')} data-testid="column-settings">
          <Icon name="sliders" width={16} height={16} />
        </IconButton>
      }
    >
      <p className="mb-2 text-sm text-muted">{t('scr.report-findings.columns.hint')}</p>
      <ul className="flex flex-col gap-0.5" data-testid="column-settings-list">
        {order.map((id, i) => {
          const locked = LOCKED_COLUMNS.has(id);
          return (
            <li key={id} className="flex items-center gap-2 rounded-sm px-1 py-0.5" data-column={id}>
              <Checkbox
                className="min-w-0 flex-1"
                label={name(id)}
                checked={locked || !hidden.has(id)}
                disabled={locked}
                onCheckedChange={(v) => toggle(id, v)}
                {...(locked ? { description: t('scr.report-findings.columns.locked') } : {})}
              />
              <IconButton size="sm" aria-label={t('scr.report-findings.columns.moveUp', { name: name(id) })} disabled={i === 0} onClick={() => onOrderChange(shiftColumn(order, id, -1))}>
                <KitIcon name="chevronUp" size={16} />
              </IconButton>
              <IconButton size="sm" aria-label={t('scr.report-findings.columns.moveDown', { name: name(id) })} disabled={i === order.length - 1} onClick={() => onOrderChange(shiftColumn(order, id, 1))}>
                <KitIcon name="chevronDown" size={16} />
              </IconButton>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex justify-end">
        <Button variant="ghost" size="sm" disabled={isDefault} onClick={onReset}>
          {t('scr.report-findings.columns.reset')}
        </Button>
      </div>
    </Popover>
  );
}
