import { useMemo } from 'react';
import { adaptProductDetail, adaptProductSummaries } from '../api/adapters';
import { useDataMode, pickByMode } from '../api/dataMode';
import type { ProductInput, ProductSummary } from '../api/domain';
import { createProduct, deleteProduct, getProduct, getPipeline, listProducts, updateProduct } from '../api/endpoints';
import { invalidate, qk } from '../api/queryKeys';
import { useApiClient, useApiMutation, useApiQuery } from '../api/queryClient';
import type { ProductInputRaw } from '../api/types';
import { useProductsStore } from '../screens/products/_parts/store';
import { scanDue } from '../mocks/selectors';
import { combine, fromQuery, readyResult, type DataResult } from './result';

/**
 * PRODUCTS domain: the registry list, and the three writes the registry (and later the settings page) needs.
 * Reference implementation of the data-hook pattern (see ./README.md): both implementations are ALWAYS called (hook order
 * never depends on the mode); the live one is `enabled` only in live mode.
 */
export interface ProductsActions {
  /** Create (editor). Rejects with an ApiError: `kind: 'validation'` + `field` for a 400, `conflict` for a duplicate name. */
  create: (input: ProductInput) => Promise<{ id: string; name: string }>;
  /** Update (editor): the whole form is sent. */
  update: (id: string, input: ProductInput) => Promise<void>;
  /** Delete (ADMIN). Also removes the product's versions, memory and audit-less exceptions on the server. */
  remove: (id: string) => Promise<void>;
  /** The form values of an existing product. Live: GET /api/products/<id> (the list has no e-mail). */
  loadInput: (id: string) => Promise<ProductInput>;
}

export type ProductsData = DataResult<ProductSummary[]> & { actions: ProductsActions };

const toRaw = (input: ProductInput): ProductInputRaw => ({
  name: input.name.trim(),
  owner: input.owner.trim(),
  ownerEmail: input.ownerEmail.trim(),
  env: input.env.trim(),
  subscriptionIds: input.subscriptionIds,
  scanFrequency: input.scanFrequency,
});

/* ------------------------------------------------------------------ mock implementation (wraps the products store) */
function useMockProducts(): ProductsData {
  const products = useProductsStore((s) => s.products);
  const versions = useProductsStore((s) => s.versions);
  const addProduct = useProductsStore((s) => s.addProduct);
  const updateInStore = useProductsStore((s) => s.updateProduct);
  const deleteInStore = useProductsStore((s) => s.deleteProduct);

  const data = useMemo<ProductSummary[]>(
    () =>
      products.map((p) => {
        const own = versions.filter((v) => v.productId === p.id);
        const latest = own.at(-1);
        const due = scanDue(p.lastPublishedAt, p.scanFrequency);
        return {
          id: p.id,
          name: p.name,
          owner: p.owner,
          ownerEmail: p.ownerEmail,
          env: p.env,
          latestVersion: latest?.version ?? null,
          latestStatus: latest?.status ?? null,
          risk: p.risk,
          tier: p.tier,
          lastChecked: latest?.date ?? null,
          lastPublishedAt: p.lastPublishedAt,
          lastPublishedVersion: p.lastPublishedVersion,
          draftExists: p.draftExists,
          scanFrequency: p.scanFrequency,
          scanStatus: p.scanStatus,
          nextDue: due.nextDue,
          daysOverdue: due.daysOverdue,
          subscriptionIds: p.subscriptionIds,
          cloud: p.cloud,
          openFindings: p.openFindings,
          severity: p.severity,
          trend: own.map((v) => v.risk),
        };
      }),
    [products, versions],
  );

  const actions = useMemo<ProductsActions>(
    () => ({
      create: (input) => {
        const created = addProduct(input);
        return Promise.resolve({ id: created.id, name: created.name });
      },
      update: (id, input) => {
        updateInStore(id, input);
        return Promise.resolve();
      },
      remove: (id) => {
        deleteInStore(id);
        return Promise.resolve();
      },
      loadInput: (id) => {
        const p = useProductsStore.getState().products.find((x) => x.id === id);
        if (!p) return Promise.reject(new Error(`unknown product ${id}`));
        return Promise.resolve({ name: p.name, owner: p.owner, ownerEmail: p.ownerEmail, env: p.env, scanFrequency: p.scanFrequency, subscriptionIds: [...p.subscriptionIds] });
      },
    }),
    [addProduct, updateInStore, deleteInStore],
  );
  return { ...readyResult(data), actions };
}

/* ------------------------------------------------------------------ live implementation (react-query) */
function useLiveProducts(enabled: boolean): ProductsData {
  const qc = useApiClient();
  const listQuery = useApiQuery({ queryKey: qk.products.list, queryFn: ({ signal }) => listProducts(signal), enabled });
  const pipelineQuery = useApiQuery({ queryKey: qk.pipeline, queryFn: ({ signal }) => getPipeline(signal), enabled });
  const rawList = listQuery.data;
  const rawPipeline = pipelineQuery.data;
  const data = useMemo(() => (rawList && rawPipeline ? adaptProductSummaries(rawList, rawPipeline) : undefined), [rawList, rawPipeline]);
  const list = fromQuery(listQuery);
  const pipeline = fromQuery(pipelineQuery);

  const createMutation = useApiMutation({
    mutationFn: (input: ProductInput) => createProduct(toRaw(input)),
    onSuccess: () => invalidate.productChanged(qc),
  });
  const updateMutation = useApiMutation({
    mutationFn: ({ id, input }: { id: string; input: ProductInput }) => updateProduct(id, toRaw(input)),
    onSuccess: (_res, { id }) => Promise.all([invalidate.productChanged(qc, id), qc.invalidateQueries({ queryKey: qk.products.detail(id) })]),
  });
  const removeMutation = useApiMutation({
    mutationFn: (id: string) => deleteProduct(id),
    onSuccess: (_res, id) => invalidate.productDeleted(qc, id),
  });

  const { mutateAsync: create } = createMutation;
  const { mutateAsync: update } = updateMutation;
  const { mutateAsync: remove } = removeMutation;
  const actions = useMemo<ProductsActions>(
    () => ({
      create: async (input) => {
        const p = await create(input);
        return { id: p.id, name: p.name };
      },
      update: async (id, input) => {
        await update({ id, input });
      },
      remove: async (id) => {
        await remove(id);
      },
      loadInput: async (id) => {
        const d = adaptProductDetail(await qc.fetchQuery({ queryKey: qk.products.detail(id), queryFn: ({ signal }) => getProduct(id, signal), staleTime: 0 }));
        return { name: d.name, owner: d.owner, ownerEmail: d.ownerEmail, env: d.env, scanFrequency: d.scanFrequency, subscriptionIds: d.subscriptionIds };
      },
    }),
    [create, update, remove, qc],
  );
  return { ...combine([list, pipeline], data), actions };
}

/** The products of the registry. Same shape in both modes; see ProductsActions for the writes. */
export function useProducts(): ProductsData {
  const mode = useDataMode();
  const mock = useMockProducts();
  const live = useLiveProducts(mode === 'live');
  return pickByMode(mode, mock, live);
}

/** One product by id from the same cache (undefined while loading or when it does not exist). */
export function useProductSummary(id: string | null | undefined): ProductSummary | undefined {
  const { data } = useProducts();
  return useMemo(() => (id ? data?.find((p) => p.id === id) : undefined), [data, id]);
}

/**
 * The editable values of ONE product (the settings page and the edit form). The list rows carry no e-mail, so live mode reads
 * GET /api/products/<id> (cached under `qk.products.detail`, refreshed by every product write); mock reads the products store.
 * `id: null` = no product: loading forever is avoided, the result is ready with no data.
 */
export function useProductInput(id: string | null): DataResult<ProductInput | undefined> {
  const mode = useDataMode();
  const live = mode === 'live';
  const stored = useProductsStore((s) => (id ? s.products.find((p) => p.id === id) : undefined));
  const mock = useMemo<ProductInput | undefined>(
    () => (stored ? { name: stored.name, owner: stored.owner, ownerEmail: stored.ownerEmail, env: stored.env, scanFrequency: stored.scanFrequency, subscriptionIds: [...stored.subscriptionIds] } : undefined),
    [stored],
  );
  const query = useApiQuery({ queryKey: qk.products.detail(id ?? ''), queryFn: ({ signal }) => getProduct(id ?? '', signal), enabled: live && !!id });
  const raw = query.data;
  const liveInput = useMemo<ProductInput | undefined>(() => {
    if (!raw) return undefined;
    const d = adaptProductDetail(raw);
    return { name: d.name, owner: d.owner, ownerEmail: d.ownerEmail, env: d.env, scanFrequency: d.scanFrequency, subscriptionIds: d.subscriptionIds };
  }, [raw]);
  const liveResult = fromQuery({ ...query, data: liveInput });
  return pickByMode(mode, readyResult(mock), id ? liveResult : readyResult<ProductInput | undefined>(undefined));
}
