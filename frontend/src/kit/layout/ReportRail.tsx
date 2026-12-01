import { useId, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { useStoredString } from './hooks';
import { Icon } from './Icon';

export interface ReportRailProps {
  /** Visible title of the open rail AND the accessible name of the complementary landmark. */
  title: string;
  /** Storage id: the choice (open | closed) is remembered per id under `cspm2_rail_<id>`; no choice = `defaultOpen`. */
  id: string;
  /** What the rail does before the user chooses. */
  defaultOpen: boolean;
  /** Content of the slim strip shown while collapsed (not rotated text: numbers and icons). */
  strip: ReactNode;
  /** Stretch to the height of the row and scroll inside (master-detail steps) instead of sticking to the top of the page. */
  fill?: boolean;
  /** Width of the open rail in px. */
  width?: number;
  className?: string;
  children: ReactNode;
}

/** Width of the collapsed strip (px). */
export const RAIL_STRIP_WIDTH = 56;

/**
 * The persistent side card of a report: a collapsible complementary landmark at the inline-end of the page. Open = a card
 * of `width` px with a header and a scrolling body; collapsed = a slim strip with an expand button and `strip` content.
 * The choice is remembered per step. It sticks to the top while the page scrolls (`fill` = full row height instead).
 */
export function ReportRail({ title, id, defaultOpen, strip, fill = false, width = 320, className, children }: ReportRailProps) {
  const { t } = useI18n();
  const [choice, setChoice] = useStoredString(`cspm2_rail_${id}`, 'auto');
  const open = choice === 'open' ? true : choice === 'closed' ? false : defaultOpen;
  const bodyId = useId();
  // Open: as tall as its content, up to the free height of the page (then it scrolls inside). Collapsed: always that full
  // height, so the strip reads as a slim column and not as a small card.
  const place = fill ? 'min-h-0 self-stretch' : `sticky top-5 self-start ${open ? 'max-h-[calc(100vh-var(--topbar-h)-10.5rem)]' : 'h-[calc(100vh-var(--topbar-h)-10.5rem)]'}`;
  const shell = 'flex shrink-0 flex-col rounded-lg border border-hairline bg-surface shadow-1';

  if (!open) {
    return (
      <aside aria-label={title} data-testid="report-rail" data-state="closed" className={cx(shell, 'items-center gap-4 py-3', place, className)} style={{ inlineSize: RAIL_STRIP_WIDTH }}>
        <button
          type="button"
          onClick={() => setChoice('open')}
          aria-expanded={false}
          aria-label={t('kit.layout.rail.expand')}
          className="kit-focus grid size-9 place-items-center rounded-md text-muted [--kit-radius:var(--radius-md)] hover:bg-hover hover:text-heading"
        >
          <Icon name="panel-end" directional width={18} height={18} />
        </button>
        {strip}
      </aside>
    );
  }
  return (
    <aside aria-label={title} data-testid="report-rail" data-state="open" className={cx(shell, 'overflow-hidden', place, className)} style={{ inlineSize: width }}>
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-hairline ps-4 pe-2">
        <h2 className="truncate text-md font-semibold text-heading">{title}</h2>
        <button
          type="button"
          onClick={() => setChoice('closed')}
          aria-expanded
          aria-controls={bodyId}
          aria-label={t('kit.layout.rail.collapse')}
          className="kit-focus grid size-8 place-items-center rounded-md text-muted [--kit-radius:var(--radius-md)] hover:bg-hover hover:text-heading"
        >
          <Icon name="panel-end" directional width={18} height={18} />
        </button>
      </header>
      <div id={bodyId} data-testid="report-rail-body" className="min-h-0 flex-1 overflow-y-auto">
        {children}
      </div>
    </aside>
  );
}
