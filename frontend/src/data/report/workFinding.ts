import type { DocFinding } from '../../lib/report/doc';
import { isCategory, isSeverity } from '../../lib/report/legacy';
import type { Category, Finding, Severity, TechLine } from '../../mocks/types';
import type { LocalEvidence, NoteItem, WorkFinding } from '../../screens/report/_parts/model';

/**
 * DocFinding -> the findings WORKSPACE's row type (`WorkFinding`, still the mock-shaped model the Findings screen renders).
 * The document is the source of truth; this is a pure, one-way VIEW used while the workspace is migrated to the store
 * (package C removes it). Fields the legacy snapshot has no place for get neutral values (never fixture strings):
 *   carried:   id, title, severity, category, description, impact, recs -> recommendations, policies -> standards,
 *              technical lines -> {label, value}, priority, owner, exception (state + reason), notes, evidence (data URLs),
 *              `_matchedLoosely` -> looseMatch, `_wasTempActioned` -> wasTempActioned, `_resources` -> resourceCount
 *   mock-only: source ('manual'), productId (''), env ('prod'), createdAt / updatedAt ('': the detail pane hides "first seen"),
 *              history (empty), exception.by / .date ('')
 */
export type { Category, Severity };

/** `Label: value` -> a TechLine (a line without a colon is a label with an empty value). */
export function techLineOf(line: string): TechLine {
  const i = line.indexOf(':');
  return i < 0 ? { label: line.trim(), value: '' } : { label: line.slice(0, i).trim(), value: line.slice(i + 1).trim() };
}

function stateOf(f: DocFinding): Finding['state'] {
  if (!f.exception.active) return 'normal';
  if (f.exception.kind === 'acknowledge') return 'acknowledged';
  if (f.exception.source === 'temp_excepted') return 'temporary';
  return 'excluded';
}

/** Rough size of a data URL in KB (base64 payload). */
const sizeKbOf = (url: string): number => Math.max(1, Math.round(((url.length - url.indexOf(',') - 1) * 3) / 4 / 1024));

const cache = new WeakMap<DocFinding, WorkFinding>();

export function docToWork(f: DocFinding): WorkFinding {
  const hit = cache.get(f);
  if (hit) return hit;
  const state = stateOf(f);
  const evidence: LocalEvidence[] = f.evidence.map((url, i) => ({ id: `${f.uid}-ev${i}`, kind: 'screenshot', name: `evidence-${i + 1}`, caption: '', sizeKb: sizeKbOf(url), url }));
  const notesList: NoteItem[] = f.notes.map((n, i) => ({ id: `${f.uid}-n${i}`, author: typeof n.by === 'string' ? n.by : '', at: n.time, text: n.text }));
  const work: WorkFinding = {
    id: f.id,
    source: 'manual',
    severity: isSeverity(f.severity) ? f.severity : 'medium',
    category: isCategory(f.category) ? f.category : 'CSPM',
    title: f.title,
    state,
    looseMatch: f._matchedLoosely === true,
    owner: f.owner,
    priority: f.priority,
    description: f.description,
    impact: f.impact,
    recommendations: [...f.recs],
    technical: f.technical.map(techLineOf),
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
  };
  cache.set(f, work);
  return work;
}
