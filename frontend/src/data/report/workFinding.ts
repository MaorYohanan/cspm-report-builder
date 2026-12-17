import type { DocFinding, DocException } from '../../lib/report/doc';
import { EOL_ROWS_KEY, readEolRows, type EolRow } from '../../lib/wiz/eolRows';
import { isValidDataUrl, evidenceSizeKb } from '../../lib/report/evidenceImage';
import { formatNoteTime, noteInstant } from '../../lib/report/findingEdit';
import { isCategory, isSeverity } from '../../lib/report/legacy';
import type { Category, Finding, Severity, TechLine } from '../../mocks/types';
import type { LocalEvidence, NoteItem, WorkFinding } from '../../screens/report/_parts/model';
import { parseTechnicalLine, technicalLineText } from '../../screens/report/_parts/technicalLines';

/**
 * DocFinding <-> the findings WORKSPACE's row type (`WorkFinding`, the model the Findings screen renders and the action hooks
 * edit). The document is the source of truth.
 *
 * READ (`docToWork`, pure, memoised per DocFinding object so an untouched finding keeps its identity):
 *   carried:   id, title, severity, category, description, impact, recs -> recommendations, policies -> standards,
 *              technical lines -> {label, value, href?} (legacy `Label: value`, labelless lines, `Reference: [name](url)`),
 *              priority, owner, exception (state + reason), notes ({text,time} -> notesList), evidence (valid image data URLs
 *              only, named `evidence-N.png`), `_matchedLoosely` -> looseMatch, `_wasTempActioned` -> wasTempActioned,
 *              `_resources` -> resourceCount
 *   mock-only: source ('manual'), productId (''), env ('prod'), createdAt / updatedAt ('': the detail pane hides "first seen"),
 *              history (empty), exception.by / .date ('')
 *   hidden:    `uid` and `doc` (the DocFinding the row was made from): they let a row copy (`{...row, owner}`) or an undo snapshot
 *              find its way back to the document without any lookup.
 *
 * WRITE (`applyWork(base, row)`): only the fields the row CHANGED relative to `docToWork(base)` are converted back, everything
 * else keeps the document's own value byte for byte (an unknown severity string, a technical line that was not touched, a note
 * with extra keys, `extra` bags ...). Unmapped row fields (history, createdAt, productId ...) are dropped: the legacy snapshot
 * has no place for them.
 */
export type { Category, Severity };

/** `Label: value` -> a TechLine (a line without a label is a row with an empty label, a Reference line carries its link). */
export const techLineOf = (line: string): TechLine => parseTechnicalLine(line);

function stateOf(f: DocFinding): Finding['state'] {
  if (!f.exception.active) return 'normal';
  if (f.exception.kind === 'acknowledge') return 'acknowledged';
  if (f.exception.source === 'temp_excepted') return 'temporary';
  return 'excluded';
}

const EV_ID = /-ev(\d+)$/;
const NOTE_ID = /-n(\d+)$/;

const cache = new WeakMap<DocFinding, WorkFinding>();

export function docToWork(f: DocFinding): WorkFinding {
  const hit = cache.get(f);
  if (hit) return hit;
  const state = stateOf(f);
  const sev = f.severity.trim().toLowerCase();
  const evidence: LocalEvidence[] = [];
  f.evidence.forEach((url, i) => {
    if (isValidDataUrl(url)) evidence.push({ id: `${f.uid}-ev${i}`, kind: 'screenshot', name: `evidence-${evidence.length + 1}.png`, caption: '', sizeKb: evidenceSizeKb(url), url });
  });
  const notesList: NoteItem[] = f.notes.map((n, i) => {
    const at = noteInstant(n.time);
    return { id: `${f.uid}-n${i}`, author: typeof n.by === 'string' ? n.by : '', at: at ?? '', label: n.time, text: n.text };
  });
  const eolRows = readEolRows(f.extra?.[EOL_ROWS_KEY]);
  const work: WorkFinding = {
    id: f.id,
    source: 'manual',
    severity: isSeverity(sev) ? sev : 'medium',
    category: isCategory(f.category) ? f.category : 'CSPM',
    title: f.title,
    state,
    looseMatch: f._matchedLoosely === true,
    owner: f.owner,
    priority: f.priority,
    description: f.description,
    impact: f.impact,
    recommendations: [...f.recs],
    technical: f.technical.filter((l) => l.trim() !== '').map(parseTechnicalLine),
    standards: [...f.policies],
    evidence,
    notes: '',
    ...(state !== 'normal' ? { exception: { kind: state === 'acknowledged' ? ('acknowledge' as const) : state === 'temporary' ? ('temporary' as const) : ('exclude' as const), reason: f.exception.reason, by: '', date: '' } } : {}),
    productId: '',
    env: 'prod',
    resourceCount: f._resources?.length ?? 0,
    createdAt: '',
    updatedAt: '',
    notesList,
    history: [],
    aiEnriched: (f.recs[0] ?? '').startsWith('\u{1F916}'),
    originId: f.id,
    ...(f._wasTempActioned ? { wasTempActioned: true } : {}),
    uid: f.uid,
    doc: f,
    ...(eolRows.length ? { eolRows } : {}),
  };
  cache.set(f, work);
  return work;
}

/* ------------------------------------------------------------------ write */
const sameList = (a: readonly string[], b: readonly string[]): boolean => a === b || (a.length === b.length && a.every((x, i) => x === b[i]));
const sameLine = (a: TechLine, b: TechLine): boolean => a.label === b.label && a.value === b.value && (a.href ?? '') === (b.href ?? '');
const sameLines = (a: readonly TechLine[], b: readonly TechLine[]): boolean => a === b || (a.length === b.length && a.every((x, i) => sameLine(x, b[i] as TechLine)));

const sameEolRows = (a: readonly EolRow[] | undefined, b: readonly EolRow[] | undefined): boolean => a === b || JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** Technical rows -> legacy lines; a row that still equals one of the document's own lines gives that line back unchanged. */
function mergeTechnical(base: readonly string[], rows: readonly TechLine[]): string[] {
  const pool = base.map((raw) => ({ raw, parsed: parseTechnicalLine(raw), used: false }));
  return rows.map((row) => {
    const hit = pool.find((p) => !p.used && p.raw.trim() !== '' && sameLine(p.parsed, row));
    if (hit) {
      hit.used = true;
      return hit.raw;
    }
    return technicalLineText(row);
  });
}

/** Evidence rows -> data URLs. A row whose id points at a stored entry with the same url keeps it; anything else is new. Entries the row view never showed (not a valid image) stay. */
function mergeEvidence(base: readonly string[], rows: readonly LocalEvidence[], uid: string): string[] {
  const keep = new Set<number>();
  const added: string[] = [];
  for (const e of rows) {
    const m = EV_ID.exec(e.id);
    const idx = m?.[1] !== undefined && e.id.startsWith(uid) ? Number(m[1]) : -1;
    if (idx >= 0 && base[idx] === e.url) keep.add(idx);
    else if (isValidDataUrl(e.url)) added.push(e.url);
  }
  const kept = base.filter((url, i) => keep.has(i) || !isValidDataUrl(url));
  return [...kept, ...added];
}

function mergeNotes(base: DocFinding, rows: readonly NoteItem[]): DocFinding['notes'] {
  return rows.map((n) => {
    const m = NOTE_ID.exec(n.id);
    const idx = m?.[1] !== undefined && n.id.startsWith(base.uid) ? Number(m[1]) : -1;
    const old = idx >= 0 ? base.notes[idx] : undefined;
    if (old && old.text === n.text) return old;
    return { text: n.text, time: n.label ?? (n.at ? formatNoteTime(new Date(n.at)) : '') };
  });
}

/** A brand-new exception object per the legacy shapes (findings.js 590-668, 4288). */
function freshException(state: Finding['state'], reason: string): DocException {
  if (state === 'normal') return { active: false, reason: '' };
  if (state === 'temporary') return { active: true, reason: '', source: 'temp_excepted' };
  if (state === 'acknowledged') return { active: true, reason, kind: 'acknowledge' };
  return { active: true, reason };
}

/** Is `s` a state that hides / marks the finding (everything but `normal`)? */
const dismissedState = (s: Finding['state']): boolean => s !== 'normal';

/**
 * The document finding after the row's changes. Returns `base` itself (same object) when the row changed nothing the document
 * stores, so callers can skip the write.
 */
export function applyWork(base: DocFinding, row: WorkFinding): DocFinding {
  const was = docToWork(base);
  if (row === was) return base;
  const out: DocFinding = { ...base };
  let changed = false;
  const set = <K extends keyof DocFinding>(key: K, value: DocFinding[K]) => {
    out[key] = value;
    changed = true;
  };
  if (row.id !== was.id) set('id', row.id);
  if (row.title !== was.title) set('title', row.title);
  if (row.severity !== was.severity) set('severity', row.severity);
  if (row.category !== was.category) set('category', row.category);
  if (row.description !== was.description) set('description', row.description);
  if (row.impact !== was.impact) set('impact', row.impact);
  if (row.owner !== was.owner) set('owner', row.owner);
  if (row.priority !== was.priority) set('priority', row.priority);
  if (!sameList(row.recommendations, was.recommendations)) set('recs', [...row.recommendations]);
  if (!sameList(row.standards, was.standards)) set('policies', [...row.standards]);
  if (!sameLines(row.technical, was.technical)) set('technical', mergeTechnical(base.technical, row.technical));
  if (row.evidence !== was.evidence && !(row.evidence.length === was.evidence.length && row.evidence.every((e, i) => e.id === was.evidence[i]?.id && e.url === was.evidence[i]?.url))) set('evidence', mergeEvidence(base.evidence, row.evidence, base.uid));
  if (row.notesList !== was.notesList && !(row.notesList.length === was.notesList.length && row.notesList.every((n, i) => n.id === was.notesList[i]?.id && n.text === was.notesList[i]?.text))) set('notes', mergeNotes(base, row.notesList));

  if (!sameEolRows(row.eolRows, was.eolRows)) set('extra', { ...base.extra, [EOL_ROWS_KEY]: row.eolRows ?? [] });

  if (row.looseMatch !== was.looseMatch) {
    if (row.looseMatch) set('_matchedLoosely', true);
    else {
      delete out._matchedLoosely;
      changed = true;
    }
  }
  if ((row.wasTempActioned === true) !== (was.wasTempActioned === true)) {
    if (row.wasTempActioned) set('_wasTempActioned', true);
    else {
      delete out._wasTempActioned;
      delete out._tempActionReason;
      changed = true;
    }
  }

  const reason = row.exception?.reason ?? '';
  if (row.state !== was.state) {
    set('exception', freshException(row.state, reason));
    // An explicit user action settles the loose match; dismissing also makes the "was temporary last time" reminder stale (legacy BL-12 / BL-24).
    if (out._matchedLoosely) delete out._matchedLoosely;
    if (dismissedState(row.state)) {
      delete out._wasTempActioned;
      delete out._tempActionReason;
    }
  } else if (row.state !== 'normal' && reason !== (was.exception?.reason ?? '')) {
    set('exception', { ...base.exception, reason });
  }
  return changed ? out : base;
}

/** An empty document finding with the same defaults `docToWork` reads back (so a field left at its default is not "changed"). */
function blankDoc(uid: string): DocFinding {
  return { uid, id: '', title: '', severity: 'medium', category: 'CSPM', description: '', impact: '', technical: [], policies: [], recs: [], priority: '', owner: '', evidence: [], exception: { active: false, reason: '' }, notes: [], extra: {} };
}

/** One row back to a document finding: its own `doc` plus the row's changes, or a brand-new finding (`newUid`) for a row the document never had. */
export function workToDoc(row: WorkFinding, newUid: () => string): DocFinding {
  const base = row.doc ?? blankDoc(row.uid ?? newUid());
  return applyWork(base, row);
}
