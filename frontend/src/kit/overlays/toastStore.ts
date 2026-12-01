export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  action?: ToastAction;
  /** Milliseconds before auto-dismiss. Default 30 000 (as in the legacy UI). Use Infinity to keep it until closed. */
  duration?: number;
  /** Secondary line under the message. */
  description?: string;
  /** Reuse an id to replace an existing toast instead of stacking another. */
  id?: string;
}

export interface ToastItem {
  id: string;
  kind: ToastKind;
  message: string;
  description?: string;
  action?: ToastAction;
  duration: number;
}

export const MAX_TOASTS = 5;
export const DEFAULT_TOAST_DURATION = 30_000;

let items: ToastItem[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => {
  items = [...items];
  listeners.forEach((l) => l());
};

export const subscribeToasts = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const toastSnapshot = () => items;

function push(kind: ToastKind, message: string, opts: ToastOptions = {}): string {
  const id = opts.id ?? `toast-${++seq}`;
  const item: ToastItem = {
    id,
    kind,
    message,
    description: opts.description,
    action: opts.action,
    duration: opts.duration ?? DEFAULT_TOAST_DURATION,
  };
  const existing = items.findIndex((t) => t.id === id);
  if (existing >= 0) items[existing] = item;
  else items.push(item);
  // Max five on screen: the oldest make room for the newest.
  if (items.length > MAX_TOASTS) items = items.slice(items.length - MAX_TOASTS);
  emit();
  return id;
}

export function removeToast(id: string): void {
  if (!items.some((t) => t.id === id)) return;
  items = items.filter((t) => t.id !== id);
  emit();
}

/** Imperative toast API. Messages are plain text. Returns the toast id (for `toast.dismiss(id)`). */
export const toast = {
  info: (message: string, opts?: ToastOptions) => push('info', message, opts),
  success: (message: string, opts?: ToastOptions) => push('success', message, opts),
  warning: (message: string, opts?: ToastOptions) => push('warning', message, opts),
  error: (message: string, opts?: ToastOptions) => push('error', message, opts),
  /** Dismiss one toast, or all when no id is given. */
  dismiss: (id?: string) => {
    if (id) removeToast(id);
    else {
      items = [];
      emit();
    }
  },
};
