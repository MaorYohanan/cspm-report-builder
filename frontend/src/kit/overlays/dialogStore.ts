/**
 * Message content is always plain text, never HTML. A string keeps its line breaks; an array renders one paragraph per
 * string and `{ list: [...] }` entries as bullet lists (no `<br>` hacks, nothing is ever parsed as markup).
 */
export type DialogBlock = string | { list: readonly string[] };
export type DialogMessage = string | readonly DialogBlock[];

export interface ConfirmOptions {
  title: string;
  message?: DialogMessage;
  /** Destructive action: danger styling, default focus on Cancel, Enter never confirms implicitly. */
  danger?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface AlertOptions {
  title: string;
  message?: DialogMessage;
  /** Visual tone of the icon. */
  tone?: 'info' | 'success' | 'warning' | 'error';
  okLabel?: string;
}

export interface PromptOptions {
  title: string;
  message?: DialogMessage;
  label: string;
  defaultValue?: string;
  placeholder?: string;
  multiline?: boolean;
  required?: boolean;
  /** Return an error message to keep the dialog open, or null when the value is acceptable. */
  validate?: (value: string) => string | null;
  confirmLabel?: string;
  cancelLabel?: string;
}

export type DialogRequest =
  | { id: number; kind: 'confirm'; options: ConfirmOptions; resolve: (v: boolean) => void; closing: boolean; opener: HTMLElement | null }
  | { id: number; kind: 'alert'; options: AlertOptions; resolve: (v: void) => void; closing: boolean; opener: HTMLElement | null }
  | { id: number; kind: 'prompt'; options: PromptOptions; resolve: (v: string | null) => void; closing: boolean; opener: HTMLElement | null };

/** Distribute Omit over the union so each variant keeps its own fields. */
type NewRequest = DialogRequest extends infer R ? (R extends DialogRequest ? Omit<R, 'id' | 'closing' | 'opener'> : never) : never;

const EXIT_MS = 140;
let nextId = 1;
let queue: DialogRequest[] = [];
const listeners = new Set<() => void>();
const emit = () => {
  queue = [...queue];
  listeners.forEach((l) => l());
};
export const subscribeDialogs = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const dialogSnapshot = () => queue;

function enqueue(req: NewRequest): void {
  // Remember where focus was so it can return there when the (trigger-less) dialog closes. Queued requests inherit the first opener.
  const active = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const opener = queue.length > 0 ? (queue[0]?.opener ?? null) : active;
  queue.push({ ...req, id: nextId++, closing: false, opener } as DialogRequest);
  emit();
}

/** Resolve a request now; remove it after the exit animation so the next queued dialog follows. */
export function settleDialog(req: DialogRequest, value: boolean | string | null | void): void {
  if (req.closing) return;
  req.closing = true;
  (req.resolve as (v: unknown) => void)(value);
  emit();
  setTimeout(() => {
    queue = queue.filter((r) => r !== req);
    emit();
  }, EXIT_MS);
}

/** Promise-based replacement for styledConfirm() / window.confirm(). Resolves true only on explicit confirmation. */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => enqueue({ kind: 'confirm', options, resolve }));
}

/** Replacement for window.alert(): resolves when the user acknowledges. */
export function alertDialog(options: AlertOptions | string): Promise<void> {
  const o: AlertOptions = typeof options === 'string' ? { title: options } : options;
  return new Promise((resolve) => enqueue({ kind: 'alert', options: o, resolve }));
}

/** Replacement for window.prompt(): string on confirm, null on cancel/dismiss. */
export function promptText(options: PromptOptions): Promise<string | null> {
  return new Promise((resolve) => enqueue({ kind: 'prompt', options, resolve }));
}

export const confirm = confirmDialog;
export const alert = alertDialog;
export const notify = alertDialog;
export const dialogs = { confirm: confirmDialog, alert: alertDialog, notify: alertDialog, prompt: promptText };

/** Test helper: drop everything pending (resolving as cancelled). */
export function resetDialogs(): void {
  for (const r of queue) {
    if (r.kind === 'confirm') r.resolve(false);
    else if (r.kind === 'prompt') r.resolve(null);
    else r.resolve();
  }
  queue = [];
  emit();
}

