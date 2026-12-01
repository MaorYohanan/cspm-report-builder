import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';

export interface MasterDetailProps {
  master: ReactNode;
  detail: ReactNode;
  /** Storage id: the master width is remembered under `cspm2_split_<id>`. */
  id: string;
  defaultWidth?: number;
  minMaster?: number;
  maxMaster?: number;
  /** Detail pane never shrinks below this (the master gives way). */
  minDetail?: number;
  className?: string;
}

const STEP = 16;
const BIG_STEP = 64;

function readWidth(key: string): number | null {
  try {
    const v = Number(localStorage.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

/**
 * Resizable list/detail split. The master pane sits at the inline-start edge (right in RTL) and its width is
 * persisted. The separator is a focusable ARIA splitter: arrows move it (Shift = bigger steps), Home/End jump to the
 * limits; dragging works with pointer events. Arrow keys are physical: the separator moves toward the pressed arrow.
 */
export function MasterDetail({ master, detail, id, defaultWidth = 440, minMaster = 320, maxMaster = 720, minDetail = 360, className }: MasterDetailProps) {
  const { t, dir } = useI18n();
  const key = `cspm2_split_${id}`;
  const rootRef = useRef<HTMLDivElement>(null);
  const [stored, setStored] = useState<number>(() => readWidth(key) ?? defaultWidth);
  const [containerW, setContainerW] = useState(0);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setContainerW(el.getBoundingClientRect().width));
    ro.observe(el);
    setContainerW(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, []);

  const upper = containerW > 0 ? Math.max(minMaster, Math.min(maxMaster, containerW - minDetail)) : maxMaster;
  const clamp = useCallback((w: number) => Math.round(Math.max(minMaster, Math.min(upper, w))), [minMaster, upper]);
  const width = clamp(stored);

  const commit = useCallback(
    (w: number) => {
      const next = clamp(w);
      setStored(next);
      try {
        localStorage.setItem(key, String(next));
      } catch {
        /* in-memory only */
      }
    },
    [clamp, key],
  );

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !rootRef.current) return;
    const rect = rootRef.current.getBoundingClientRect();
    setStored(clamp(dir === 'rtl' ? rect.right - e.clientX : e.clientX - rect.left));
  };
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    setDragging(false);
    commit(width);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? BIG_STEP : STEP;
    // The master is on the inline-start side: pressing the arrow that points AWAY from it widens it.
    const widen = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const narrow = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === widen) commit(width + step);
    else if (e.key === narrow) commit(width - step);
    else if (e.key === 'Home') commit(minMaster);
    else if (e.key === 'End') commit(upper);
    else return;
    e.preventDefault();
  };

  return (
    <div ref={rootRef} className={cx('flex h-full min-h-0 min-w-0', dragging && 'select-none', className)}>
      <div className="min-h-0 shrink-0 overflow-auto" style={{ inlineSize: width }}>
        {master}
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('kit.layout.split.resize')}
        aria-valuenow={width}
        aria-valuemin={minMaster}
        aria-valuemax={upper}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
        className={cx('group relative z-sticky w-px shrink-0 cursor-col-resize touch-none bg-hairline outline-none hover:bg-accent focus-visible:bg-accent', dragging && 'bg-accent')}
      >
        <span aria-hidden="true" className="absolute inset-y-0 -inset-x-1.5 group-focus-visible:outline-2 group-focus-visible:outline-focus" />
      </div>
      <div tabIndex={0} className="min-h-0 min-w-0 flex-1 overflow-auto focus-visible:outline-offset-[-3px]">
        {detail}
      </div>
    </div>
  );
}
