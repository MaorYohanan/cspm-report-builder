import { create } from 'zustand';
import { MEMORY_ENTRIES, PRODUCTS, PRODUCT_VERSIONS, SCAN_RESULTS, TODAY, riskTier, scanDue, type MemoryEntry, type Product, type ProductVersion, type ScanResult } from '../../../mocks';

/** Editable part of a product (the product form). */
export interface ProductInput {
  name: string;
  owner: string;
  ownerEmail: string;
  env: Product['env'];
  scanFrequencyDays: number;
  subscriptionIds: string[];
}

export const CURRENT_USER = 'דנה כהן';

interface ProductsState {
  products: Product[];
  versions: ProductVersion[];
  memory: MemoryEntry[];
  scans: ScanResult[];
  /** Subscription ids each scan covered (fixture scans: every subscription of the product). */
  scanSubs: Record<string, string[]>;
  addProduct: (input: ProductInput) => Product;
  updateProduct: (id: string, input: ProductInput) => void;
  deleteProduct: (id: string) => void;
  addVersion: (productId: string, version: string, note: string) => ProductVersion;
  publishVersion: (id: string) => void;
  deleteVersion: (id: string) => void;
  updateMemory: (id: string, patch: Partial<Pick<MemoryEntry, 'reason' | 'looseMatch'>>) => void;
  removeMemory: (ids: readonly string[]) => void;
  addScan: (scan: ScanResult, subscriptions: string[]) => void;
  reset: () => void;
}

const initial = () => ({
  products: [...PRODUCTS],
  versions: [...PRODUCT_VERSIONS],
  memory: [...MEMORY_ENTRIES],
  scans: [...SCAN_RESULTS],
  scanSubs: Object.fromEntries(SCAN_RESULTS.map((x) => [x.id, [...(PRODUCTS.find((p) => p.id === x.productId)?.subscriptionIds ?? [])]])),
});

const slug = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'product';

/**
 * Client-side mock state of the products screens: the fixtures are the initial value, every write only changes this
 * store (no network). `reset()` restores the fixtures (tests).
 */
export const useProductsStore = create<ProductsState>((set, get) => ({
  ...initial(),
  addProduct: (input) => {
    const taken = new Set(get().products.map((p) => p.id));
    let id = slug(input.name);
    for (let i = 2; taken.has(id); i += 1) id = `${slug(input.name)}-${i}`;
    const due = scanDue(null, input.scanFrequencyDays);
    const product: Product = {
      id,
      name: input.name.trim(),
      description: '',
      owner: input.owner.trim(),
      ownerEmail: input.ownerEmail.trim(),
      env: input.env,
      cloud: 'GCP',
      version: '—',
      risk: 0,
      tier: riskTier(0),
      lastScan: null,
      scanFrequencyDays: input.scanFrequencyDays,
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
        const due = scanDue(p.lastScan, input.scanFrequencyDays);
        return { ...p, name: input.name.trim(), owner: input.owner.trim(), ownerEmail: input.ownerEmail.trim(), env: input.env, scanFrequencyDays: input.scanFrequencyDays, subscriptionIds: input.subscriptionIds, scanStatus: due.status };
      }),
    })),
  deleteProduct: (id) =>
    set((s) => ({
      products: s.products.filter((p) => p.id !== id),
      versions: s.versions.filter((v) => v.productId !== id),
      memory: s.memory.filter((m) => m.productId !== id),
      scans: s.scans.filter((x) => x.productId !== id),
    })),
  addVersion: (productId, version, note) => {
    const product = get().products.find((p) => p.id === productId);
    const v: ProductVersion = {
      id: `${productId}@${version}`,
      productId,
      version,
      status: 'draft',
      risk: product?.risk ?? 0,
      tier: product?.tier ?? 1,
      findingsCount: product?.openFindings ?? 0,
      date: TODAY,
      author: CURRENT_USER,
      note,
    };
    set((s) => ({ versions: [...s.versions, v], products: s.products.map((p) => (p.id === productId ? { ...p, version } : p)) }));
    return v;
  },
  publishVersion: (id) => set((s) => ({ versions: s.versions.map((v) => (v.id === id ? { ...v, status: 'published' as const } : v)) })),
  deleteVersion: (id) => set((s) => ({ versions: s.versions.filter((v) => v.id !== id) })),
  updateMemory: (id, patch) => set((s) => ({ memory: s.memory.map((m) => (m.id === id ? { ...m, ...patch } : m)) })),
  removeMemory: (ids) => set((s) => ({ memory: s.memory.filter((m) => !ids.includes(m.id)) })),
  addScan: (scan, subscriptions) =>
    set((s) => ({
      scans: [scan, ...s.scans],
      scanSubs: { ...s.scanSubs, [scan.id]: subscriptions },
      products: s.products.map((p) => (p.id === scan.productId && scan.status !== 'failed' ? { ...p, lastScan: TODAY, scanStatus: scanDue(TODAY, p.scanFrequencyDays).status } : p)),
    })),
  reset: () => set(initial()),
}));
