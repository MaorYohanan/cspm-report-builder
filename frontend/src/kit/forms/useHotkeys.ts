import { useEffect, useRef } from 'react';
import { isTypingTarget } from '../shared/isTypingTarget';

export interface HotkeyOptions {
  /** Fire even when focus is in an input/textarea/select/contenteditable. Default false. */
  allowInInputs?: boolean;
  enabled?: boolean;
}

/** Parsed combo: "mod+k" (mod = Ctrl or Cmd), "ctrl+shift+e", "/", "?". */
interface Combo {
  key: string;
  mod: boolean;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
}

function parse(combo: string): Combo {
  const parts = combo.toLowerCase().split('+');
  const key = parts.pop() ?? '';
  return { key, mod: parts.includes('mod'), ctrl: parts.includes('ctrl'), shift: parts.includes('shift'), alt: parts.includes('alt') };
}

function matches(e: KeyboardEvent, c: Combo): boolean {
  if (e.key.toLowerCase() !== c.key) return false;
  const modPressed = e.ctrlKey || e.metaKey;
  if (c.mod) {
    if (!modPressed) return false;
  } else if (c.ctrl) {
    if (!e.ctrlKey) return false;
  } else if (modPressed) return false;
  // Printable symbols such as "/" or "?" are already shift-dependent on some layouts, so shift is only enforced when asked for.
  if (c.shift && !e.shiftKey) return false;
  if (c.alt !== e.altKey) return false;
  return true;
}

/**
 * Small scoped keyboard-shortcut helper (document-level keydown). Ignores typing targets unless `allowInInputs`,
 * ignores IME composition and already-handled events. Handlers may be inline functions (kept in a ref).
 */
export function useHotkeys(combo: string, handler: (e: KeyboardEvent) => void, { allowInInputs = false, enabled = true }: HotkeyOptions = {}): void {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    if (!enabled) return;
    const parsed = parse(combo);
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (!allowInInputs && isTypingTarget(e.target)) return;
      if (!matches(e, parsed)) return;
      ref.current(e);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [combo, allowInInputs, enabled]);
}
