import './kit.css';

/*
 * Shared class strings (static literals so Tailwind can see them). Density-aware: heights and font size come from
 * --control-h / --control-h-sm / --fs-ui, which density.css switches for comfortable vs compact.
 */

/** Border box for text-like controls; the inner <input> carries no border/ring of its own. */
export const FIELD_BOX =
  'flex w-full min-w-0 items-center gap-2 rounded-md border border-control bg-input text-ink transition-colors duration-[var(--dur-fast)] ' +
  'has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-focus has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-focus ' +
  'has-[input:focus-visible]:border-focus has-[textarea:focus-visible]:border-focus ' +
  'data-[invalid=true]:border-danger has-[:disabled]:cursor-not-allowed has-[:disabled]:bg-sunken has-[:disabled]:text-subtle';

export const FIELD_BOX_SIZES = {
  md: 'min-h-[var(--control-h)] px-3',
  sm: 'min-h-[var(--control-h-sm)] px-2.5',
} as const;

/** The bare <input>/<textarea> inside FIELD_BOX. */
export const FIELD_INNER =
  'kit-no-ring min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 text-[length:var(--fs-ui)] leading-[var(--lh-ui)] text-ink outline-none placeholder:text-subtle disabled:cursor-not-allowed';

export const FIELD_ADORNMENT = 'flex shrink-0 items-center gap-1 text-muted';

/** Popup surfaces (menus, popovers, listboxes, tooltips). */
export const POPUP = 'rounded-lg border border-hairline bg-raised text-ink shadow-2';

/** Highlightable row inside menus/listboxes. Hover/highlight, chosen and open states come from .pick-item (src/styles/rows.css). */
export const ROW_ITEM =
  'pick-item kit-focus-inset relative flex w-full cursor-default items-center gap-2 rounded-sm px-2.5 py-2 text-start text-[length:var(--fs-ui)] outline-none select-none ' +
  'data-[disabled]:text-subtle data-[disabled]:pointer-events-none aria-disabled:text-subtle';
