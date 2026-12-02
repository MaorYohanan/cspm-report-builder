import type { LibraryFileLive } from '../../../api/domain';
import { messageKeyOf } from '../../../api/errorMessages';
import type { BulkOutcome } from '../../../data/throttle';
import type { MessageKey, Params } from '../../../i18n';

/** What a finished bulk action says to the user: one message per outcome class, each with the toast tone it deserves. */
export interface Note {
  tone: 'success' | 'warning' | 'error';
  text: string;
}

interface Fmt {
  t: (key: MessageKey, params?: Params) => string;
  n: (value: number) => string;
}

/** At most three names (a file name is long); the rest is "...". */
export function nameList(names: readonly string[]): string {
  return names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')}…`;
}

/**
 * UTF-8 pre-check of an upload: the server decodes the file as UTF-8 BEFORE it parses it, so a file in another encoding is an HTTP 500
 * there (not a 400), and the run would stop. A browser that cannot read the file (no `arrayBuffer`) lets the server decide.
 */
export async function readsAsUtf8(file: File): Promise<boolean> {
  if (typeof file.arrayBuffer !== 'function') return true;
  try {
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
    return true;
  } catch {
    return false;
  }
}

/** The ids a bulk delete took off the server: deleted, or a 404 (already gone). */
export function removedIds(outcome: BulkOutcome<LibraryFileLive>): Set<string> {
  return new Set([...outcome.done, ...outcome.failed.filter((f) => f.error.kind === 'notFound').map((f) => f.item)].map((f) => f.id));
}

/** The summary of a bulk delete (`null` when the run was cancelled: the screen is gone). */
export function describeBulkDelete(outcome: BulkOutcome<LibraryFileLive>, { t, n }: Fmt): Note | null {
  if (outcome.cancelled) return null;
  const gone = outcome.failed.filter((f) => f.error.kind === 'notFound').length;
  const removed = outcome.done.length + gone;
  const hard = outcome.failed.filter((f) => f.error.kind !== 'notFound' && f.error !== outcome.stopped);
  if (outcome.stopped) {
    // The request that hit the limit did not delete its file, so it is still selected like the ones never tried.
    const left = outcome.remaining.length + 1;
    if (outcome.stopped.kind === 'rateLimit') return { tone: 'warning', text: t('scr.library.bulkRateLimited', { done: n(removed), left: n(left) }) };
    return { tone: 'error', text: t('scr.library.bulkStopped', { done: n(removed), reason: t(messageKeyOf(outcome.stopped)), left: n(left) }) };
  }
  const firstHard = hard[0];
  if (firstHard) {
    const reason = t(messageKeyOf(firstHard.error));
    if (removed === 0) return { tone: 'error', text: t('scr.library.bulkNothing', { reason }) };
    return { tone: 'warning', text: t('scr.library.bulkFailed', { done: n(removed), failed: n(hard.length), reason }) };
  }
  if (gone > 0) return { tone: 'success', text: t('scr.library.bulkDeletedGone', { count: n(removed), gone: n(gone) }) };
  return { tone: 'success', text: t('scr.library.bulkDeleted', { count: n(removed) }) };
}

/** The messages of a finished upload run: files saved, files the server found not to be JSON, other failures, and why the run stopped. */
export function describeUpload(outcome: BulkOutcome<File>, { t, n }: Fmt): Note[] {
  if (outcome.cancelled) return [];
  const notes: Note[] = [];
  if (outcome.done.length > 0) notes.push({ tone: 'success', text: t('scr.library.uploaded', { count: n(outcome.done.length) }) });
  const others = outcome.failed.filter((f) => f.error !== outcome.stopped);
  const invalid = others.filter((f) => f.error.kind === 'validation');
  const rest = others.filter((f) => f.error.kind !== 'validation');
  if (invalid.length > 0) notes.push({ tone: 'error', text: t('scr.library.upload.invalidJson', { names: nameList(invalid.map((f) => f.item.name)) }) });
  const firstRest = rest[0];
  if (firstRest) notes.push({ tone: 'error', text: t('scr.library.upload.failed', { names: nameList(rest.map((f) => f.item.name)), reason: t(messageKeyOf(firstRest.error)) }) });
  const stopped = outcome.stopped;
  if (stopped) {
    const hit = outcome.failed.find((f) => f.error === stopped);
    if (stopped.kind === 'rateLimit') notes.push({ tone: 'warning', text: t('scr.library.upload.rateLimited', { done: n(outcome.done.length), left: n(outcome.remaining.length + 1) }) });
    else if (stopped.status === 500 && hit) notes.push({ tone: 'error', text: t('scr.library.upload.server500', { name: hit.item.name, left: n(outcome.remaining.length) }) });
    else notes.push({ tone: 'error', text: t('scr.library.upload.stopped', { done: n(outcome.done.length), reason: t(messageKeyOf(stopped)), left: n(outcome.remaining.length + 1) }) });
  }
  return notes;
}
