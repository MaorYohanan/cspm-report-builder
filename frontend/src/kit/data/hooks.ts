import { useEffect, useState, type RefObject } from 'react';

/** Width of an element in CSS px (ResizeObserver); `fallback` is used before the first measurement and in jsdom. */
export function useMeasuredWidth<E extends HTMLElement>(ref: RefObject<E | null>, fallback: number): number {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const read = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setWidth(w);
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

/** Row height from the density token (--row-h), re-read when <html data-density> changes. */
export function useRowHeight(fallback = 56): number {
  const [h, setH] = useState(fallback);
  useEffect(() => {
    const read = () => setH(parseInt(getComputedStyle(document.documentElement).getPropertyValue('--row-h'), 10) || fallback);
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-density'] });
    return () => mo.disconnect();
  }, [fallback]);
  return h;
}
