import type { MessageKey, PluralKey } from '../../../i18n';
import { REPORT, type FindingState } from '../../../mocks';
import type { WorkFinding } from './model';

/**
 * Product Memory side effects of the report actions, at MOCK level (decision: UI + local state only, no persistence).
 * The write table is `.plan/ui-upgrade/phase3-wiring-spec.md` section 2 (delete -> `deleted`, exclude -> `excepted`,
 * acknowledge -> `acknowledged`, temporary -> `temp_excepted` per contributing subscription, un-dismiss -> DELETE entry).
 * This module decides WHICH feedback the user gets (legacy `saveToProductMemory` / `removeFromProductMemory` and the
 * temporary-action fallbacks, findings.js 1036-1047, 4269-4339); the copy never claims more than the legacy did.
 */
export interface MemoryContext {
  /** A product is selected (legacy `ProductsPanel.selectedProduct`). Without one nothing can be remembered. */
  hasProduct: boolean;
}

export type MemoryNote =
  | { kind: 'saved'; count: number }
  | { kind: 'noProduct' }
  | { kind: 'noSubscription' }
  | { kind: 'ruleCovered' }
  | { kind: 'removed' }
  | { kind: 'merged'; id: string };

/**
 * The subscriptions a finding contributes (legacy `memorySubscriptionsForSave`: `_sourceSubscriptions`). A manually added
 * finding has none, so nothing can be remembered for it (legacy: "only for Wiz-sourced findings").
 */
export function memorySubscriptions(f: Pick<WorkFinding, 'source' | 'env'>): string[] {
  if (f.source === 'manual') return [];
  return [...(REPORT.envStages.find((s) => s.env === f.env)?.subscriptions ?? [])];
}

/** Outcome of a memory WRITE (exclude / acknowledge / temporary / delete): what was saved, or why it was not. */
export function writeNote(f: Pick<WorkFinding, 'source' | 'env'>, ctx: MemoryContext, opts: { ruleCovered?: boolean } = {}): MemoryNote {
  if (opts.ruleCovered) return { kind: 'ruleCovered' };
  if (!ctx.hasProduct) return { kind: 'noProduct' };
  const subs = memorySubscriptions(f);
  return subs.length === 0 ? { kind: 'noSubscription' } : { kind: 'saved', count: subs.length };
}

/** Outcome of a memory REMOVE (un-dismiss): only said when there was something to remove. The server also clears same-rule siblings, so no exact count is claimed. */
export function removeNote(f: Pick<WorkFinding, 'source' | 'env'>, ctx: MemoryContext): MemoryNote | null {
  return ctx.hasProduct && memorySubscriptions(f).length > 0 ? { kind: 'removed' } : null;
}

/** The note a state transition of one finding produces: dismissing writes, restoring removes, anything else is silent. */
export function transitionNote(prev: FindingState, next: FindingState, f: Pick<WorkFinding, 'source' | 'env'>, ctx: MemoryContext): MemoryNote | null {
  if (prev === next) return null;
  if (next === 'normal') return removeNote(f, ctx);
  return writeNote(f, ctx);
}

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;
type TranslatePlural = (base: PluralKey, count: number, params?: Record<string, string | number>) => string;

export function memoryNoteText(note: MemoryNote, t: Translate, tp: TranslatePlural): string {
  switch (note.kind) {
    case 'saved':
      return tp('scr.report-findings.memory.saved', note.count);
    case 'noProduct':
      return t('scr.report-findings.memory.noProduct');
    case 'noSubscription':
      return t('scr.report-findings.memory.noSubscription');
    case 'ruleCovered':
      return t('scr.report-findings.memory.ruleCovered');
    case 'removed':
      return t('scr.report-findings.memory.removed');
    case 'merged':
      return t('scr.report-findings.memory.merged', { id: note.id });
  }
}

/** One toast line: the action message, then the memory outcome (legacy appended the fallback note to the same toast). */
export function withMemory(message: string, notes: ReadonlyArray<MemoryNote | null>, t: Translate, tp: TranslatePlural): string {
  const texts = [...new Set(notes.filter((n): n is MemoryNote => n !== null).map((n) => memoryNoteText(n, t, tp)))];
  return texts.length === 0 ? message : t('scr.report-findings.toast.withMemory', { message, memory: texts.join(' · ') });
}
