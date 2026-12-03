import type { DocFinding, Uid } from './doc';

/**
 * Pure editing rules of the working report's findings (legacy `findings.js`): the id scheme, the explicit "Renumber ids"
 * action, duplicate-as-clone and the note timestamp format. No React, no store: the Findings workspace calls these.
 */

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Legacy `generateNextId`: `PREFIX-NNN`, one more than the highest number any id starting `PREFIX-<digits>` carries. */
export function nextFindingId(prefix: string, findings: ReadonlyArray<{ id: string }>): string {
  const p = prefix || 'CSPM';
  const re = new RegExp(`^${escapeRe(p)}-(\\d+)`);
  let max = 0;
  for (const f of findings) {
    const m = re.exec(f.id || '');
    if (m?.[1]) max = Math.max(max, parseInt(m[1], 10));
  }
  return `${p}-${String(max + 1).padStart(3, '0')}`;
}

const ID_PREFIX_RE = /^([A-Z]+)-\d+/;

/**
 * Legacy `reorderFindingIds` as a pure function: every category is renumbered 001, 002 ... in LIST order. An id that does
 * not look like `PREFIX-NNN` is left alone. Returns the new id per index (same length as the input) and how many changed.
 */
export function renumberIds(findings: ReadonlyArray<{ id: string }>): { ids: string[]; changed: number } {
  const counters = new Map<string, number>();
  let changed = 0;
  const ids = findings.map((f) => {
    const m = ID_PREFIX_RE.exec(f.id || '');
    if (!m?.[1]) return f.id;
    const n = (counters.get(m[1]) ?? 0) + 1;
    counters.set(m[1], n);
    const next = `${m[1]}-${String(n).padStart(3, '0')}`;
    if (next !== f.id) changed += 1;
    return next;
  });
  return { ids, changed };
}

/** Would renumbering change anything? (the menu entry is disabled when the ids are already tidy). */
export const needsRenumber = (findings: ReadonlyArray<{ id: string }>): boolean => renumberIds(findings).changed > 0;

/** Deep copy of one JSON-safe value (a finding's lists, exception, notes and `extra` bag). */
function deepCopy<T>(v: T): T {
  return typeof structuredClone === 'function' ? structuredClone(v) : (JSON.parse(JSON.stringify(v)) as T);
}

/**
 * Legacy duplicate (findings.js 179-189): a deep clone of the finding (exception, evidence, notes and every `_` field
 * included) with the next free id of its CATEGORY, inserted right after the original. `uid` is fresh; the Wiz import
 * de-duplication key is dropped (the clone is not a second import of the same source row).
 */
export function cloneFinding(original: DocFinding, findings: ReadonlyArray<{ id: string }>, uid: Uid): DocFinding {
  const copy = deepCopy(original);
  delete copy._wizSourceId;
  return { ...copy, uid, id: nextFindingId(original.category || 'CSPM', findings) };
}

/** Insert `copy` right after the finding with `afterUid` (the end when it is not found). */
export function insertAfter<T extends { uid: Uid }>(list: readonly T[], afterUid: Uid, copy: T): T[] {
  const i = list.findIndex((f) => f.uid === afterUid);
  if (i < 0) return [...list, copy];
  return [...list.slice(0, i + 1), copy, ...list.slice(i + 1)];
}

/* ------------------------------------------------------------------ notes */

/**
 * Legacy note time (findings.js 299-300): `toLocaleDateString('he-IL') + ' ' + toLocaleTimeString('he-IL', hh:mm)`. Written in
 * that exact style so the legacy app, which shows the string as is, reads what this UI writes.
 */
export function formatNoteTime(at: Date): string {
  return `${at.toLocaleDateString('he-IL')} ${at.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`;
}

/** A note time this UI can localise (an ISO instant), else `null`: the stored text is then shown as written (legacy notes). */
export function noteInstant(time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T/.test(time)) return null;
  return Number.isNaN(new Date(time).getTime()) ? null : time;
}
