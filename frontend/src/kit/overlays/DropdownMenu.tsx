import * as RMenu from '@radix-ui/react-dropdown-menu';
import type { ReactElement, ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { KitIcon } from '../forms/icons';
import { Kbd } from '../forms/Kbd';
import { POPUP, ROW_ITEM } from '../forms/styles';
import './overlays.css';

interface EntryBase {
  /** Stable key. */
  id: string;
}

export interface MenuItemEntry extends EntryBase {
  type?: 'item';
  label: ReactNode;
  icon?: ReactNode;
  /** Keycap hint(s), e.g. ['Shift', 'E']. Display only: the shortcut itself is wired by the caller. */
  shortcut?: readonly string[];
  description?: ReactNode;
  onSelect?: () => void;
  /** Destructive styling (danger colour). */
  destructive?: boolean;
  disabled?: boolean;
  /** Type-ahead text when `label` is not a string. */
  textValue?: string;
}

export interface MenuCheckboxEntry extends EntryBase {
  type: 'checkbox';
  label: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  shortcut?: readonly string[];
  disabled?: boolean;
}

export interface MenuRadioEntry extends EntryBase {
  type: 'radio';
  value: string;
  onValueChange: (value: string) => void;
  options: readonly { value: string; label: ReactNode; disabled?: boolean }[];
}

export interface MenuSeparatorEntry extends EntryBase {
  type: 'separator';
}

export interface MenuLabelEntry extends EntryBase {
  type: 'label';
  label: ReactNode;
}

export interface MenuSubEntry extends EntryBase {
  type: 'submenu';
  label: ReactNode;
  icon?: ReactNode;
  items: readonly MenuEntry[];
  disabled?: boolean;
}

export type MenuEntry = MenuItemEntry | MenuCheckboxEntry | MenuRadioEntry | MenuSeparatorEntry | MenuLabelEntry | MenuSubEntry;

const DESTRUCTIVE = 'text-danger data-[highlighted]:bg-danger-tint';

function Keys({ keys }: { keys?: readonly string[] }) {
  if (!keys?.length) return null;
  return (
    <span dir="ltr" className="ms-auto flex shrink-0 items-center gap-1 ps-4" aria-hidden="true">
      {keys.map((k) => (
        <Kbd key={k}>{k}</Kbd>
      ))}
    </span>
  );
}

/** Reserved leading slot so checkable and plain items line up. */
const Slot = ({ children }: { children?: ReactNode }) => <span className="grid size-4 shrink-0 place-items-center text-accent">{children}</span>;

function renderEntries(entries: readonly MenuEntry[]): ReactNode {
  return entries.map((e) => {
    switch (e.type) {
      case 'separator':
        return <RMenu.Separator key={e.id} className="-mx-1 my-1 h-px bg-hairline" />;
      case 'label':
        return (
          <RMenu.Label key={e.id} className="px-2.5 py-1.5 text-xs font-semibold text-muted">
            {e.label}
          </RMenu.Label>
        );
      case 'checkbox':
        return (
          <RMenu.CheckboxItem key={e.id} checked={e.checked} onCheckedChange={e.onCheckedChange} disabled={e.disabled} className={ROW_ITEM}>
            <Slot>
              <RMenu.ItemIndicator>
                <KitIcon name="check" size={14} strokeWidth={2.4} />
              </RMenu.ItemIndicator>
            </Slot>
            <span className="min-w-0 flex-1 truncate">{e.label}</span>
            <Keys keys={e.shortcut} />
          </RMenu.CheckboxItem>
        );
      case 'radio':
        return (
          <RMenu.RadioGroup key={e.id} value={e.value} onValueChange={e.onValueChange}>
            {e.options.map((o) => (
              <RMenu.RadioItem key={o.value} value={o.value} disabled={o.disabled} className={ROW_ITEM}>
                <Slot>
                  <RMenu.ItemIndicator>
                    <span className="block size-2 rounded-pill bg-accent" />
                  </RMenu.ItemIndicator>
                </Slot>
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
              </RMenu.RadioItem>
            ))}
          </RMenu.RadioGroup>
        );
      case 'submenu':
        return (
          <RMenu.Sub key={e.id}>
            <RMenu.SubTrigger disabled={e.disabled} className={ROW_ITEM}>
              {e.icon && <Slot>{e.icon}</Slot>}
              <span className="min-w-0 flex-1 truncate">{e.label}</span>
              <KitIcon name="chevronEnd" size={14} className="text-muted" />
            </RMenu.SubTrigger>
            <RMenu.Portal>
              <RMenu.SubContent sideOffset={4} alignOffset={-5} collisionPadding={8} className={cx(POPUP, 'kit-anim-pop z-dropdown min-w-44 p-1')}>
                {renderEntries(e.items)}
              </RMenu.SubContent>
            </RMenu.Portal>
          </RMenu.Sub>
        );
      default:
        return (
          <RMenu.Item key={e.id} disabled={e.disabled} textValue={e.textValue} onSelect={() => e.onSelect?.()} className={cx(ROW_ITEM, e.destructive && DESTRUCTIVE)}>
            {e.icon && <Slot>{e.icon}</Slot>}
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{e.label}</span>
              {e.description && <span className="truncate text-xs font-normal text-muted">{e.description}</span>}
            </span>
            <Keys keys={e.shortcut} />
          </RMenu.Item>
        );
    }
  });
}

export interface DropdownMenuProps {
  /** A single focusable element (Button, IconButton...). It receives aria-haspopup/expanded from Radix. */
  trigger: ReactElement;
  items: readonly MenuEntry[];
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'bottom';
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Accessible name of the menu itself (defaults to the trigger's name). */
  'aria-label'?: string;
  className?: string;
}

/**
 * Data-driven menu on Radix DropdownMenu: roving focus, type-ahead, Escape, Arrow keys, checkable and radio items,
 * submenus that open toward the inline end (left in RTL), and focus returns to the trigger on close.
 */
export function DropdownMenu({ trigger, items, align = 'start', side = 'bottom', open, onOpenChange, className, ...rest }: DropdownMenuProps) {
  const { dir } = useI18n();
  return (
    <RMenu.Root dir={dir} modal={false} open={open} onOpenChange={onOpenChange}>
      <RMenu.Trigger asChild>{trigger}</RMenu.Trigger>
      <RMenu.Portal>
        <RMenu.Content
          align={align}
          side={side}
          sideOffset={6}
          collisionPadding={8}
          aria-label={rest['aria-label']}
          className={cx(POPUP, 'kit-anim-pop z-dropdown max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-48 overflow-y-auto p-1', className)}
        >
          {renderEntries(items)}
        </RMenu.Content>
      </RMenu.Portal>
    </RMenu.Root>
  );
}
