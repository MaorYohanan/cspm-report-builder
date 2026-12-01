import { create } from 'zustand';
import { planNextVersion, planScanDraft, type VersionSaveKind } from '../../../lib/versioning';
import type { ScanFrequency } from '../../../lib/productRules';
import { MEMORY_ENTRIES, NOW, PRODUCTS, PRODUCT_VERSIONS, SCAN_RESULTS, TODAY, riskTier, scanDue, type MemoryEntry, type Product, type ProductVersion, type ScanResult } from '../../../mocks';
import { simulatedDraftRisk, simulatedUnmatched } from '../../../mocks/ext-products';
import { UNMATCHED_BY_SCAN } from '../../../mocks/scans';
import { sweepIds } from './memoryModel';
import { buildScanResult, type ScanPlan, type ScanStartError } from './scanModel';

/** Editable part of a product (the product form). `env` is free text (max 100). */
export interface ProductInput {
  name: string;
  owner: string;
  ownerEmail: string;
  env: string;
  scanFrequency: ScanFrequency;
  subscriptionIds: string[];
}

export const CURRENT_USER = 'דנה כהן';

export type SaveVersionResult = { ok: true; id: string; version: string; kind: VersionSaveKind } | { ok: false; reason: 'draft_exists' | 'no_draft' };
export type DeleteVersionResult = { ok: true } | { ok: false; reason: 'published' | 'scanRunning' | 'notFound' };
export type StartScanResult = { ok: true; scanId: string; version: string } | { ok: false; reason: ScanStartError };

interface ProductsState {
  products: Product[];
  /** Every version of every product in SAVE order (oldest first): the last of a product is its "latest" (the backend orders by id). */
  versions: ProductVersion[];
  memory: MemoryEntry[];
  scans: ScanResult[];
  /** Subscription ids each scan covered (fixture scans: every subscription of the product). */
  scanSubs: Record<string, string[]>;
  /** Memory entry ids that matched nothing at scan time, per scan (the scan result's `_unmatched_memory`). */
  unmatched: Record<string, string[]>;
  addProduct: (input: ProductInput) => Product;
  updateProduct: (id: string, input: ProductInput) => void;
  deleteProduct: (id: string) => void;
  /** Save = a DRAFT, never a published version. `draft` updates the open draft; Major/Minor are refused while a draft exists. */
  saveVersion: (productId: string, kind: VersionSaveKind, note: string) => SaveVersionResult;
  publishVersion: (id: string) => void;
  deleteVersion: (id: string) => DeleteVersionResult;
  updateMemory: (id: string, patch: Partial<Pick<MemoryEntry, 'reason'>>) => void;
  /** Removes the entries and the same-rule / same-source entries the server sweeps with them. Returns how many were deleted. */
  removeMemory: (ids: readonly string[]) => number;
  /** Starts a scan: creates the Major draft at once (like the server) and a RUNNING scan record. Nothing else changes. */
  startScan: (productId: string, subscriptions: readonly string[]) => StartScanResult;
  /** Completes a running scan (fills the draft, records the result and the unmatched memory). Idempotent. */
  finishScan: (scanId: string, plan: ScanPlan, durationMs: number) => ScanResult | null;
  /** The dialog was closed while the scan runs: the "server job" completes in the background after `ms`. */
  finishScanInBackground: (scanId: string, plan: ScanPlan, durationMs: number, ms: number) => void;
  reset: () => void;
}

const initial = () => ({
  products: [...PRODUCTS],
  versions: [...PRODUCT_VERSIONS],
  memory: [...MEMORY_ENTRIES],
  scans: [...SCAN_RESULTS],
  scanSubs: Object.fromEntries(SCAN_RESULTS.map((x) => [x.id, [...(PRODUCTS.find((p) => p.id === x.productId)?.subscriptionIds ?? [])]])),
  unmatched: Object.fromEntries(Object.entries(UNMATCHED_BY_SCAN).map(([k, v]) => [k, [...v]])),
});

const slug = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'product';

/** Versions of one product, oldest first (save order). */
export const versionsFor = (versions: readonly ProductVersion[], productId: string): ProductVersion[] => versions.filter((v) => v.productId === productId);

/** True while a scan of the product is running (the server refuses to delete versions then: HTTP 409). */
export const isScanRunning = (scans: readonly ScanResult[], productId: string): boolean => scans.some((s) => s.productId === productId && s.status === 'running');

/** Pending "server jobs" of scans whose dialog was closed (cleared by `reset`). */
const jobs = new Map<string, ReturnType<typeof setTimeout>>();
const clearJobs = () => {
  for (const id of jobs.values()) clearTimeout(id);
  jobs.clear();
};

/**
 * Client-side mock state of the products screens: the fixtures are the initial value, every write only changes this
 * store (no network). `reset()` restores the fixtures (tests).
 * Pipeline rules mirrored from the backend: a scan creates a Major draft and never changes the status / last published date;
 * only `publishVersion` does.
 */
export const useProductsStore = create<ProductsState>((set, get) => ({
  ...initial(),
  addProduct: (input) => {
    const taken = new Set(get().products.map((p) => p.id));
    let id = slug(input.name);
    for (let i = 2; taken.has(id); i += 1) id = `${slug(input.name)}-${i}`;
    const due = scanDue(null, input.scanFrequency);
    const product: Product = {
      id,
      name: input.name.trim(),
      description: '',
      owner: input.owner.trim(),
      ownerEmail: input.ownerEmail.trim(),
      env: input.env.trim(),
      cloud: 'GCP',
      version: '—',
      risk: 0,
      tier: riskTier(0),
      lastPublishedAt: null,
      lastPublishedVersion: null,
      draftExists: false,
      scanFrequency: input.scanFrequency,
      scanStatus: due.status,
      subscriptionIds: input.subscriptionIds,
      openFindings: 0,
      severity: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
    };
    set((s) => ({ products: [product, ...s.products] }));
    return product;
  },
  updateProduct: (id, input) =>
    set((s) => ({
      products: s.products.map((p) => {
        if (p.id !== id) return p;
        const due = scanDue(p.lastPublishedAt, input.scanFrequency);
        return { ...p, name: input.name.trim(), owner: input.owner.trim(), ownerEmail: input.ownerEmail.trim(), env: input.env.trim(), scanFrequency: input.scanFrequency, subscriptionIds: input.subscriptionIds, scanStatus: due.status };
      }),
    })),
  deleteProduct: (id) =>
    set((s) => ({
      products: s.products.filter((p) => p.id !== id),
      versions: s.versions.filter((v) => v.productId !== id),
      memory: s.memory.filter((m) => m.productId !== id),
      scans: s.scans.filter((x) => x.productId !== id),
    })),
  saveVersion: (productId, kind, note) => {
    const product = get().products.find((p) => p.id === productId);
    const own = versionsFor(get().versions, productId);
    const plan = planNextVersion(own.at(-1), kind);
    if (!plan.ok) return plan;
    const id = `${productId}@${plan.version}`;
    const body = { risk: product?.risk ?? 0, tier: product?.tier ?? 1, findingsCount: product?.openFindings ?? 0, date: TODAY, author: CURRENT_USER, note };
    if (kind === 'draft') {
      // The backend overwrites the draft in place: same version string, new notes, risk and findings.
      set((s) => ({ versions: s.versions.map((v) => (v.id === id ? { ...v, ...body } : v)) }));
    } else {
      const v: ProductVersion = { id, productId, version: plan.version, status: 'draft', ...body };
      set((s) => ({ versions: [...s.versions, v], products: s.products.map((p) => (p.id === productId ? { ...p, version: plan.version, draftExists: true } : p)) }));
    }
    return { ok: true, id, version: plan.version, kind };
  },
  // Publishing is what moves the pipeline: lastPublishedAt / lastPublishedVersion come from the published version only.
  publishVersion: (id) =>
    set((s) => {
      const target = s.versions.find((v) => v.id === id);
      if (!target || target.status === 'published') return s;
      return {
        versions: s.versions.map((v) => (v.id === id ? { ...v, status: 'published' as const } : v)),
        products: s.products.map((p) => {
          if (p.id !== target.productId) return p;
          const due = scanDue(TODAY, p.scanFrequency);
          return { ...p, lastPublishedAt: TODAY, lastPublishedVersion: target.version, draftExists: false, scanStatus: due.status };
        }),
      };
    }),
  deleteVersion: (id) => {
    const s = get();
    const target = s.versions.find((v) => v.id === id);
    if (!target) return { ok: false, reason: 'notFound' };
    if (target.status === 'published') return { ok: false, reason: 'published' };
    if (isScanRunning(s.scans, target.productId)) return { ok: false, reason: 'scanRunning' };
    const versions = s.versions.filter((v) => v.id !== id);
    const latest = versionsFor(versions, target.productId).at(-1);
    set({
      versions,
      products: s.products.map((p) => (p.id === target.productId ? { ...p, draftExists: false, version: latest?.version ?? '—', ...(latest ? { risk: latest.risk, tier: latest.tier } : { risk: 0, tier: riskTier(0) }) } : p)),
    });
    return { ok: true };
  },
  updateMemory: (id, patch) => set((s) => ({ memory: s.memory.map((m) => (m.id === id ? { ...m, ...patch } : m)) })),
  removeMemory: (ids) => {
    const gone = new Set(sweepIds(get().memory, ids));
    set((s) => ({ memory: s.memory.filter((m) => !gone.has(m.id)) }));
    return gone.size;
  },
  startScan: (productId, subscriptions) => {
    const s = get();
    const product = s.products.find((p) => p.id === productId);
    if (!product) return { ok: false, reason: 'notFound' };
    if (subscriptions.length === 0) return { ok: false, reason: 'noSubscriptions' };
    // The server accepts only a subset of the product's own subscriptions.
    if (!subscriptions.every((id) => product.subscriptionIds.includes(id))) return { ok: false, reason: 'invalidSubscriptions' };
    const plan = planScanDraft(versionsFor(s.versions, productId).at(-1));
    if (!plan.ok) return { ok: false, reason: 'draft_exists' };
    const scanId = `scan-${NOW.slice(0, 10)}-${productId}-${s.scans.length + 1}`;
    const draft: ProductVersion = { id: `${productId}@${plan.version}`, productId, version: plan.version, status: 'draft', risk: 0, tier: riskTier(0), findingsCount: 0, date: TODAY, author: CURRENT_USER, note: '' };
    const running: ScanResult = {
      id: scanId,
      productId,
      startedAt: NOW,
      finishedAt: null,
      status: 'running',
      fetched: 0,
      imported: 0,
      excludedByRules: 0,
      skippedRules: [],
      rulesLoadFailed: false,
      queryTypes: [],
      draftVersion: plan.version,
      triggeredBy: CURRENT_USER,
    };
    set({
      versions: [...s.versions, draft],
      scans: [running, ...s.scans],
      scanSubs: { ...s.scanSubs, [scanId]: [...subscriptions] },
      products: s.products.map((p) => (p.id === productId ? { ...p, version: plan.version, draftExists: true } : p)),
    });
    return { ok: true, scanId, version: plan.version };
  },
  finishScan: (scanId, plan, durationMs) => {
    const pending = jobs.get(scanId);
    if (pending !== undefined) clearTimeout(pending);
    jobs.delete(scanId);
    const s = get();
    const current = s.scans.find((x) => x.id === scanId);
    if (!current || current.status !== 'running') return current ?? null;
    const done = buildScanResult(current, { id: current.productId }, plan, durationMs);
    const filled = done.status !== 'failed';
    const risk = filled ? simulatedDraftRisk(done.imported) : 0;
    set({
      scans: s.scans.map((x) => (x.id === scanId ? done : x)),
      unmatched: filled ? { ...s.unmatched, [scanId]: simulatedUnmatched(current.productId, s.memory, s.scans.length) } : s.unmatched,
      // The draft of a failed scan stays (empty) until someone deletes it; the pipeline status is untouched either way.
      versions: s.versions.map((v) => (v.id === `${current.productId}@${current.draftVersion}` && filled ? { ...v, risk, tier: riskTier(risk), findingsCount: done.imported } : v)),
      products: s.products.map((p) => (p.id === current.productId && filled ? { ...p, risk, tier: riskTier(risk), openFindings: done.imported } : p)),
    });
    return done;
  },
  finishScanInBackground: (scanId, plan, durationMs, ms) => {
    const prev = jobs.get(scanId);
    if (prev !== undefined) clearTimeout(prev);
    jobs.set(
      scanId,
      setTimeout(() => {
        get().finishScan(scanId, plan, durationMs);
      }, Math.max(0, ms)),
    );
  },
  reset: () => {
    clearJobs();
    set(initial());
  },
}));
