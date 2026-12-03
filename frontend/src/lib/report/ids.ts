/**
 * `repairIds`: make finding ids non-empty and unique WITHOUT renumbering anything that is already fine (decision D2: ids stay
 * stable across deletes, so diffs, duplicates and Product Memory keep pointing at the same finding). The first holder of an id
 * keeps it; a later duplicate and an empty id get the next free number of their prefix (`EAPM-003` -> `EAPM-004`).
 * Pure and deterministic; returns what it changed so the caller can warn the user. Imports restored from a file or a
 * version may carry such ids (the legacy form never created them but a hand-edited JSON can).
 */

export interface IdRepair {
  /** Index in the list. */
  index: number;
  from: string;
  to: string;
  reason: 'empty' | 'duplicate';
}

export interface IdRepairResult<T> {
  findings: T[];
  repairs: IdRepair[];
}

const ID_RE = /^([A-Z][A-Z0-9]*)-(\d+)$/;

function prefixOf(category: string): string {
  return /^[A-Z][A-Z0-9]{1,7}$/.test(category) ? category : 'CSPM';
}

export function repairIds<T extends { id: string; category: string }>(findings: readonly T[]): IdRepairResult<T> {
  const used = new Set<string>();
  const maxByPrefix = new Map<string, number>();
  for (const f of findings) {
    if (!f.id) continue;
    used.add(f.id);
    const m = ID_RE.exec(f.id);
    if (m && m[1] && m[2]) maxByPrefix.set(m[1], Math.max(maxByPrefix.get(m[1]) ?? 0, Number(m[2])));
  }
  const taken = new Set<string>();
  const repairs: IdRepair[] = [];
  const next = (prefix: string): string => {
    let n = (maxByPrefix.get(prefix) ?? 0) + 1;
    let id = `${prefix}-${String(n).padStart(3, '0')}`;
    while (used.has(id)) {
      n += 1;
      id = `${prefix}-${String(n).padStart(3, '0')}`;
    }
    maxByPrefix.set(prefix, n);
    used.add(id);
    return id;
  };
  const out = findings.map((f, index) => {
    if (f.id && !taken.has(f.id)) {
      taken.add(f.id);
      return f;
    }
    const reason = f.id ? 'duplicate' : 'empty';
    const prefix = f.id ? (ID_RE.exec(f.id)?.[1] ?? prefixOf(f.category)) : prefixOf(f.category);
    const to = next(prefix);
    taken.add(to);
    repairs.push({ index, from: f.id, to, reason });
    return { ...f, id: to };
  });
  return { findings: out, repairs };
}
