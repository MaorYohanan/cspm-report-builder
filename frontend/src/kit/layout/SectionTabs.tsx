import { cx } from '../shared/cx';
import { AppLink } from './AppLink';

export interface SectionTab {
  id: string;
  label: string;
  /** Route of the tab (the kept view parameters are added by AppLink). */
  to: string;
}

export interface SectionTabsProps {
  tabs: readonly SectionTab[];
  /** Id of the tab of the page being shown (aria-current="page" + underline). */
  activeId: string | undefined;
  /** Accessible name of the nav landmark; must be unique on the page ("Governance sections"). */
  label: string;
  className?: string;
}

const TAB =
  '-mb-px inline-flex min-h-[var(--control-h)] items-center gap-2 border-b-2 px-3 text-md font-medium whitespace-nowrap transition-colors duration-[var(--dur-fast)] hover:text-heading';

/**
 * Secondary navigation under the page title for areas made of several pages (Governance, Admin, a product's pages).
 * Real links, not ARIA tabs: every tab is its own route, so the browser history, deep links and "open in new tab" work.
 */
export function SectionTabs({ tabs, activeId, label, className }: SectionTabsProps) {
  return (
    <nav aria-label={label} className={cx('flex items-end gap-1 overflow-x-auto border-b border-hairline', className)}>
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <AppLink key={tab.id} to={tab.to} aria-current={active ? 'page' : undefined} className={cx(TAB, active ? 'border-accent text-heading' : 'border-transparent text-muted')}>
            {tab.label}
          </AppLink>
        );
      })}
    </nav>
  );
}
