import type { MessageKey } from '../../../i18n';
import { NOW, type Category, type ExceptionKind, type FindingState, type Priority, type Severity, type TechLine } from '../../../mocks';
import { PRIORITY_BY_SEVERITY, type SmartTemplate } from '../../../mocks/ext-report-core';
import { CURRENT_USER, nextId, type HistoryItem, type LocalEvidence, type WorkFinding } from './model';

export interface TechRow {
  key: string;
  label: string;
  value: string;
}

export interface FormValues {
  id: string;
  category: Category;
  severity: Severity;
  priority: string;
  /** false = priority follows the severity (the lock hint is shown); true = the user set it by hand. */
  priorityManual: boolean;
  owner: string;
  title: string;
  description: string;
  impact: string;
  /** One recommendation per line. */
  recommendations: string;
  technical: TechRow[];
  /** The pinned last line (Reference): display name and URL. */
  refName: string;
  refUrl: string;
  standards: string[];
  /** Evidence already on the finding (edit mode); removable. */
  evidence: LocalEvidence[];
  /** Files added in this session. */
  files: File[];
  isException: boolean;
  exceptionKind: ExceptionKind;
  exceptionReason: string;
}

export type FormErrorKey = 'title' | 'description' | 'exceptionReason' | 'refUrl' | 'technical';
export type FormErrors = Partial<Record<FormErrorKey, MessageKey>>;

let rowSeq = 0;
export const newRow = (label = '', value = ''): TechRow => ({ key: `row-${++rowSeq}`, label, value });

export function emptyValues(list: readonly WorkFinding[], category: Category = 'CSPM'): FormValues {
  return {
    id: nextId(category, list),
    category,
    severity: 'medium',
    priority: PRIORITY_BY_SEVERITY.medium,
    priorityManual: false,
    owner: '',
    title: '',
    description: '',
    impact: '',
    recommendations: '',
    technical: [newRow()],
    refName: '',
    refUrl: '',
    standards: [],
    evidence: [],
    files: [],
    isException: false,
    exceptionKind: 'exclude',
    exceptionReason: '',
  };
}

export function valuesFromFinding(f: WorkFinding): FormValues {
  const ref = f.technical.find((l) => l.label === 'Reference');
  return {
    id: f.id,
    category: f.category,
    severity: f.severity,
    priority: f.priority,
    priorityManual: f.priority !== PRIORITY_BY_SEVERITY[f.severity],
    owner: f.owner,
    title: f.title,
    description: f.description,
    impact: f.impact,
    recommendations: f.recommendations.join('\n'),
    technical: f.technical.filter((l) => l.label !== 'Reference').map((l) => newRow(l.label, l.value)),
    refName: ref?.value ?? '',
    refUrl: ref?.href ?? '',
    standards: [...f.standards],
    evidence: [...f.evidence],
    files: [],
    isException: f.state !== 'normal',
    exceptionKind: f.exception?.kind ?? 'exclude',
    exceptionReason: f.exception?.reason ?? '',
  };
}

/** Fields a smart template fills (identity, owner, evidence and exception stay as the user left them). */
export function applyTemplate(v: FormValues, tpl: SmartTemplate, list: readonly WorkFinding[], mode: 'add' | 'edit'): FormValues {
  return {
    ...v,
    title: tpl.title,
    category: tpl.category,
    severity: tpl.severity,
    priority: v.priorityManual ? v.priority : PRIORITY_BY_SEVERITY[tpl.severity],
    description: tpl.description,
    impact: tpl.impact || v.impact,
    recommendations: tpl.recommendations.length ? tpl.recommendations.join('\n') : v.recommendations,
    technical: tpl.technical.length ? tpl.technical.map((l) => newRow(l.label, l.value)) : v.technical,
    id: mode === 'add' ? nextId(tpl.category, list) : v.id,
  };
}

/** The fields compared for the unsaved-changes guard. */
export const dirtySignature = (v: FormValues): string => JSON.stringify({ ...v, files: v.files.map((f) => f.name), evidence: v.evidence.map((e) => e.id), technical: v.technical.map((r) => [r.label, r.value]) });

export function validateForm(v: FormValues): FormErrors {
  const e: FormErrors = {};
  if (v.title.trim().length < 5) e.title = 'scr.report-finding-edit.err.title';
  if (v.description.trim().length < 10) e.description = 'scr.report-finding-edit.err.description';
  if (v.refUrl.trim() && !/^https?:\/\//i.test(v.refUrl.trim())) e.refUrl = 'scr.report-finding-edit.err.refUrl';
  if (v.technical.some((r) => r.value.trim() && !r.label.trim())) e.technical = 'scr.report-finding-edit.err.technical';
  if (v.isException && v.exceptionReason.trim().length < 3) e.exceptionReason = 'scr.report-finding-edit.err.reason';
  return e;
}

const STATE_OF_KIND: Record<ExceptionKind, FindingState> = { exclude: 'excluded', acknowledge: 'acknowledged', temporary: 'temporary' };

/** Turn the form into a finding (new, or the edited `base` with its notes, history and other local state kept). */
export function buildFinding(v: FormValues, base: WorkFinding | null): WorkFinding {
  const technical: TechLine[] = v.technical.filter((r) => r.label.trim() || r.value.trim()).map((r) => ({ label: r.label.trim(), value: r.value.trim() }));
  if (v.refName.trim() || v.refUrl.trim()) technical.push({ label: 'Reference', value: (v.refName || v.refUrl).trim(), ...(v.refUrl.trim() ? { href: v.refUrl.trim() } : {}) });
  const evidence: LocalEvidence[] = [
    ...v.evidence,
    ...v.files.map((file, i) => ({
      id: `ev-new-${Date.now()}-${i}`,
      kind: (file.type.startsWith('image/') ? 'screenshot' : file.name.endsWith('.log') || file.name.endsWith('.txt') ? 'log' : 'config') as LocalEvidence['kind'],
      name: file.name,
      caption: '',
      sizeKb: Math.max(1, Math.round(file.size / 1024)),
      ...(file.type.startsWith('image/') && typeof URL.createObjectURL === 'function' ? { url: URL.createObjectURL(file) } : {}),
    })),
  ];
  const state: FindingState = v.isException ? STATE_OF_KIND[v.exceptionKind] : 'normal';
  const at = NOW;
  const history: HistoryItem[] = base?.history ?? [];
  const exceptionChanged = v.isException && (base?.state !== state || base?.exception?.reason !== v.exceptionReason.trim());
  const nextHistory: HistoryItem[] = exceptionChanged ? [{ id: `${v.id}-h${history.length}`, at, by: CURRENT_USER, kind: v.exceptionKind, reason: v.exceptionReason.trim() }, ...history] : history;
  const { exception: _drop, ...rest } = base ?? ({} as Partial<WorkFinding>);
  void _drop;
  return {
    source: 'manual',
    looseMatch: false,
    productId: 'payments-platform',
    env: 'prod',
    resourceCount: 1,
    createdAt: at,
    notes: '',
    notesList: [],
    aiEnriched: false,
    ...rest,
    id: v.id,
    severity: v.severity,
    category: v.category,
    title: v.title.trim(),
    state,
    owner: v.owner,
    priority: v.priority as Priority,
    description: v.description.trim(),
    impact: v.impact.trim(),
    recommendations: v.recommendations.split('\n').map((l) => l.trim()).filter(Boolean),
    technical,
    standards: v.standards,
    evidence,
    updatedAt: at,
    history: nextHistory,
    ...(v.isException ? { exception: { kind: v.exceptionKind, reason: v.exceptionReason.trim(), by: CURRENT_USER, date: at.slice(0, 10) } } : {}),
  };
}
