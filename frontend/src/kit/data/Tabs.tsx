import * as RadixTabs from '@radix-ui/react-tabs';
import { useCallback, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { useControllable } from '../shared/useControllable';

const TRIGGER =
  '-mb-px inline-flex min-h-[var(--control-h)] items-center gap-2 border-b-2 border-transparent px-3 text-md font-medium whitespace-nowrap text-muted transition-colors duration-[var(--dur-fast)] hover:text-heading disabled:opacity-50';
const TRIGGER_ACTIVE = 'data-[state=active]:border-accent data-[state=active]:text-heading';

function Count({ value }: { value: number }) {
  const { n } = useI18n();
  return <span className="rounded-pill bg-sunken px-1.5 text-xs font-semibold text-muted tabular-nums">{n(value)}</span>;
}

export interface TabItem {
  value: string;
  label: ReactNode;
  count?: number;
  disabled?: boolean;
  content?: ReactNode;
}

export interface TabsProps {
  items: TabItem[];
  /** Accessible name of the tab list. */
  label: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  className?: string;
  contentClassName?: string;
}

/**
 * Radix tabs (roving focus, Home/End, automatic activation). Arrow keys follow the document direction: in RTL,
 * ArrowLeft moves to the NEXT tab. The direction is taken from the active language, so no provider is required.
 */
export function Tabs({ items, label, value, defaultValue, onValueChange, className, contentClassName }: TabsProps) {
  const { dir } = useI18n();
  const [current, setCurrent] = useControllable(value, defaultValue ?? items[0]?.value ?? '', onValueChange);
  return (
    <RadixTabs.Root dir={dir} value={current} onValueChange={setCurrent} className={cx('flex min-w-0 flex-col', className)}>
      <RadixTabs.List aria-label={label} className="flex items-end gap-1 overflow-x-auto border-b border-hairline">
        {items.map((it) => (
          <RadixTabs.Trigger key={it.value} value={it.value} disabled={it.disabled} className={cx(TRIGGER, TRIGGER_ACTIVE)}>
            {it.label}
            {it.count !== undefined && <Count value={it.count} />}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {items.map((it) =>
        it.content === undefined ? null : (
          <RadixTabs.Content key={it.value} value={it.value} className={cx('min-w-0 pt-4', contentClassName)}>
            {it.content}
          </RadixTabs.Content>
        ),
      )}
    </RadixTabs.Root>
  );
}

export interface AnchorTabItem {
  /** DOM id of the section this tab jumps to. */
  id: string;
  label: ReactNode;
  count?: number;
}

export interface AnchorTabsProps {
  items: AnchorTabItem[];
  label: string;
  activeId?: string;
  onActiveIdChange?: (id: string) => void;
  /** Scroll container holding the sections (defaults to the viewport). Used for scroll-spy. */
  scrollRoot?: RefObject<HTMLElement | null>;
  className?: string;
}

/** Scroll-spy tabs for long detail panes: links scroll to a section and the active tab follows the scroll position. */
export function AnchorTabs({ items, label, activeId, onActiveIdChange, scrollRoot, className }: AnchorTabsProps) {
  const [active, setActive] = useControllable(activeId, items[0]?.id ?? '', onActiveIdChange);
  const locked = useRef(false);
  const visible = useRef(new Set<string>());

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const seen = visible.current;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) seen.add(e.target.id);
          else seen.delete(e.target.id);
        }
        if (locked.current) return;
        const first = items.find((it) => seen.has(it.id));
        if (first) setActive(first.id);
      },
      { root: scrollRoot?.current ?? null, rootMargin: '0px 0px -65% 0px', threshold: 0 },
    );
    for (const it of items) {
      const el = document.getElementById(it.id);
      if (el) io.observe(el);
    }
    return () => {
      io.disconnect();
      seen.clear();
    };
  }, [items, scrollRoot, setActive]);

  const jump = useCallback(
    (id: string) => (e: React.MouseEvent) => {
      e.preventDefault();
      setActive(id);
      locked.current = true;
      const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      document.getElementById(id)?.scrollIntoView?.({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      window.setTimeout(() => {
        locked.current = false;
      }, 600);
    },
    [setActive],
  );

  return (
    <nav aria-label={label} className={cx('border-b border-hairline', className)}>
      <ul className="flex items-end gap-1 overflow-x-auto">
        {items.map((it) => (
          <li key={it.id}>
            <a href={`#${it.id}`} onClick={jump(it.id)} aria-current={active === it.id ? 'location' : undefined} data-state={active === it.id ? 'active' : 'inactive'} className={cx(TRIGGER, TRIGGER_ACTIVE)}>
              {it.label}
              {it.count !== undefined && <Count value={it.count} />}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
