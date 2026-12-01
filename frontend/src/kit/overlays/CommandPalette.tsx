import * as RDialog from '@radix-ui/react-dialog';
import { Command, useCommandState } from 'cmdk';
import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { KitIcon, Spinner, type KitIconName } from '../forms/icons';
import { Kbd } from '../forms/Kbd';
import { useReturnFocus } from './useReturnFocus';
import './overlays.css';

export interface PaletteItem {
  id: string;
  label: string;
  /** Extra search terms (e.g. English aliases of a Hebrew label). */
  keywords?: readonly string[];
  /** Secondary text after the label (e.g. a path or an owner). */
  secondary?: string;
  /** Identifier shown as an LTR mono pill (e.g. EAPM-003). It is also searchable. */
  code?: string;
  icon?: KitIconName;
  /** Keycap hint(s) such as ['G', 'M'] or ['Shift', 'E'] (display only). */
  shortcut?: readonly string[];
  /** Trailing badge/slot (state chip, count). */
  trailing?: ReactNode;
  disabled?: boolean;
  onSelect: () => void;
}

export interface PaletteGroup {
  id: string;
  heading: string;
  items: readonly PaletteItem[];
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Data only: the palette knows nothing about the app. Typical groups: pages, findings, actions. */
  groups: readonly PaletteGroup[];
  placeholder?: string;
  emptyText?: string;
  /** Set when results come from a server: disables local filtering and shows a spinner while loading. */
  onQueryChange?: (query: string) => void;
  loading?: boolean;
  /** Custom filter (cmdk signature: value, search, keywords -> score 0..1). Default: cmdk fuzzy match. */
  filter?: (value: string, search: string, keywords?: string[]) => number;
}

const ITEM =
  'pick-item kit-focus-inset flex min-h-10 cursor-default items-center gap-3 rounded-md px-3 py-2 text-[length:var(--fs-ui)] outline-none select-none data-[disabled=true]:text-subtle';

const GROUP_HEADING = '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted';

/** An empty cmdk list is a listbox without options (an a11y violation), so the list is hidden when nothing matches and the message sits outside it. */
function PaletteList({ groups, emptyText, run }: { groups: readonly PaletteGroup[]; emptyText: string; run: (item: PaletteItem) => void }) {
  const count = useCommandState((st) => st.filtered.count);
  return (
    <>
      {count === 0 && (
        <p role="status" className="px-3 py-8 text-center text-sm text-muted">
          {emptyText}
        </p>
      )}
      <Command.List hidden={count === 0} className="min-h-0 flex-1 overflow-y-auto p-2">
        {groups.map((g) => (
          <Command.Group key={g.id} heading={g.heading} className={GROUP_HEADING}>
            {g.items.map((item) => (
              <Command.Item
                key={item.id}
                value={`${g.id} ${item.id} ${item.label}`}
                keywords={[...(item.keywords ?? []), ...(item.code ? [item.code] : []), ...(item.secondary ? [item.secondary] : [])]}
                disabled={item.disabled}
                onSelect={() => run(item)}
                className={ITEM}
              >
                {item.icon && <KitIcon name={item.icon} size={18} className="text-muted" />}
                <span className="flex min-w-0 flex-1 items-baseline gap-2">
                  <span dir="auto" className="truncate">
                    {item.label}
                  </span>
                  {item.secondary && (
                    <span dir="auto" className="truncate text-sm text-muted">
                      {item.secondary}
                    </span>
                  )}
                </span>
                {item.code && <span className="mono-pill shrink-0">{item.code}</span>}
                {item.trailing}
                {item.shortcut && (
                  <span dir="ltr" className="flex shrink-0 items-center gap-1" aria-hidden="true">
                    {item.shortcut.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </span>
                )}
              </Command.Item>
            ))}
          </Command.Group>
        ))}
      </Command.List>
    </>
  );
}

/**
 * Modal command palette on cmdk: type to filter (fuzzy, Hebrew and Latin), Arrow keys to move, Enter to run, Esc to close.
 * Built on the same Radix Dialog as the rest of the kit (focus trap, aria-modal, focus returns to the opener).
 */
export function CommandPalette({ open, onOpenChange, groups, placeholder, emptyText, onQueryChange, loading, filter }: CommandPaletteProps) {
  const { t } = useI18n();
  const returnFocus = useReturnFocus(open);
  const run = (item: PaletteItem) => {
    onOpenChange(false);
    item.onSelect();
  };
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="kit-anim-overlay fixed inset-0 z-overlay bg-scrim" />
        <RDialog.Content
          aria-describedby={undefined}
          aria-modal="true"
          onCloseAutoFocus={returnFocus}
          className="kit-anim-pop kit-no-ring fixed inset-x-0 top-[12vh] z-modal mx-auto flex max-h-[min(70vh,560px)] w-[min(100vw_-_32px,640px)] flex-col overflow-hidden rounded-xl border border-hairline bg-raised text-ink shadow-3"
        >
          <RDialog.Title className="sr-only">{t('kit.overlays.palette.label')}</RDialog.Title>
          <Command label={t('kit.overlays.palette.label')} shouldFilter={!onQueryChange} filter={filter} loop vimBindings={false} className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center gap-3 border-b border-hairline px-4">
              <KitIcon name="search" size={18} className="text-muted" />
              <Command.Input
                autoFocus
                placeholder={placeholder ?? t('kit.overlays.palette.placeholder')}
                onValueChange={onQueryChange}
                className="kit-no-ring h-12 min-w-0 flex-1 border-0 bg-transparent text-lg text-ink outline-none placeholder:text-subtle"
              />
              {loading && <Spinner size={16} className="text-muted" />}
              <Kbd>Esc</Kbd>
            </div>
            <PaletteList groups={groups} emptyText={emptyText ?? t('kit.overlays.palette.empty')} run={run} />
            <div className={cx('flex items-center gap-4 border-t border-hairline bg-surface px-4 py-2 text-xs text-muted')}>
              <span className="flex items-center gap-1.5">
                <span dir="ltr" className="flex items-center gap-1">
                <Kbd>
                  <KitIcon name="arrowUp" size={12} />
                </Kbd>
                <Kbd>
                  <KitIcon name="arrowDown" size={12} />
                </Kbd>
                </span>
                {t('kit.overlays.palette.navigate')}
              </span>
              <span className="flex items-center gap-1.5">
                <Kbd>Enter</Kbd>
                {t('kit.overlays.palette.open')}
              </span>
              <span className="flex items-center gap-1.5">
                <Kbd>Esc</Kbd>
                {t('kit.overlays.palette.close')}
              </span>
            </div>
          </Command>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
