import type { DocCtx, DocFinding, DocFormDraft, DocMeta } from './doc';
import { draftToLegacy, findingToLegacy, metaToLegacy } from './convert';
import { SNAPSHOT_VERSION, type LegacySnapshot } from './legacy';

/**
 * `buildSnapshot(doc, purpose)`: the legacy snapshot a given consumer may receive. ONE function so the four writers cannot drift.
 *
 *   purpose    notes  formDraft  extras  `_` fields  `_wizSourceId`  uid
 *   autosave   keep   keep       keep    keep        drop (legacy)   never
 *   version    drop   drop       drop    keep        drop            never
 *   file       drop   drop       drop    keep        drop            never
 *   render     drop   drop       drop    keep        drop            never
 *
 * Versions are immutable and shared, so the local-only parts (notes, the half-typed form, a Wiz import key) never reach them
 * (decision D1). `render` is what the PDF / preview receives; `riskLabel` resolves an `auto` report risk (decision D3) for
 * the three non-autosave purposes (the autosave keeps the stored text).
 */
export type SnapshotPurpose = 'autosave' | 'version' | 'file' | 'render';

export interface SnapshotSource {
  meta: DocMeta;
  findings: readonly DocFinding[];
  formDraft: DocFormDraft | null;
  extras: Record<string, unknown>;
  ctx?: Pick<DocCtx, 'riskAuto'>;
}

export interface BuildSnapshotOptions {
  /** The computed risk tier label; used when `doc.ctx.riskAuto` and the purpose is not `autosave`. */
  riskLabel?: string;
}

export function buildSnapshot(doc: SnapshotSource, purpose: SnapshotPurpose, opts: BuildSnapshotOptions = {}): LegacySnapshot {
  const local = purpose === 'autosave';
  const meta = metaToLegacy(doc.meta);
  if (!local && doc.ctx?.riskAuto && opts.riskLabel !== undefined) meta.reportRisk = opts.riskLabel;
  const findings = doc.findings.map((f) => findingToLegacy(f, { notes: local, wizSourceId: false }));
  const out: LegacySnapshot = { version: SNAPSHOT_VERSION, meta, findings };
  if (local) {
    if (doc.formDraft) out.formDraft = draftToLegacy(doc.formDraft);
    Object.assign(out, doc.extras);
  }
  return out;
}

/* ------------------------------------------------------------------ hash */

/** FNV-1a over UTF-16 code units (32 bit), base 36. Not cryptographic: change detection only. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * Change-detection hash of the REPORT (meta + every finding), for "unsaved changes". The legacy one was findings count + JSON
 * length, which a same-length edit and every `meta` edit slipped past. Default purpose `version`: it answers "differs from what
 * a saved version would contain?" (notes and the half-typed form do not count).
 */
export function docHash(doc: SnapshotSource, purpose: SnapshotPurpose = 'version'): string {
  const json = JSON.stringify(buildSnapshot(doc, purpose));
  return `${doc.findings.length}-${json.length}-${fnv1a(json)}`;
}
