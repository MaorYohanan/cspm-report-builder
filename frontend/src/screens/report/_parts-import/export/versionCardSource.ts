import { useCallback, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { messageKeyOf } from '../../../../api/errorMessages';
import { classifyVersionError, isNoWorkingReport, useProducts, useVersions } from '../../../../data';
import { liveReportDoc, markReportSaved, syncLoadedStatus } from '../../../../data/report';
import { readBaseline } from '../../../../lib/report/replaceGuard';
import { browserStorage } from '../../../../data/report/instances';
import type { MessageKey } from '../../../../i18n';
import { defaultSaveEnvironment, inEnvironment, versionText, type VersionLike, type VersionSaveKind } from '../../../../lib/versioning';
import { PRODUCTS, PRODUCT_BY_ID, REPORT, versionsOf } from '../../../../mocks';

/**
 * What the Save-a-version card needs from "the outside", behind ONE interface so the card renders the same in both modes.
 *  - MOCK: the fixture products and a timer that stands in for the two server calls (the card's old behaviour, unchanged).
 *  - LIVE: the product of the working report (`ctx.productId`), its real versions (`useVersions`), and the two real calls:
 *    create (always a draft; `draft` updates the open one in place), then a separate publish. After each success the report
 *    document learns it (`markReportSaved`: `ctx.loaded`, the saved baseline, an immediate autosave flush).
 */

export type SaveIssue = 'draftExists' | 'noDraft' | 'conflict' | 'noReport' | 'other';
/** `version` is the text to show (`1.0`, or `1.0 (prod)`); `key` is the version KEY the publish call needs (live; absent = `version`). */
export type SaveOutcome = { ok: true; version: string; key?: string } | { ok: false; issue: SaveIssue; errorKey?: MessageKey };
export type PublishOutcome = { ok: true } | { ok: false; issue: 'already' | 'other'; errorKey?: MessageKey };

export interface PickerOption {
  value: string;
  label: string;
  /** `{versionText}` is composed by the card (it owns the translations): the raw parts are given. */
  latest: VersionLike | null;
  owner: string;
}

export interface CardSource {
  live: boolean;
  productId: string;
  productName: string;
  env: string | null;
  /** Live only: no product chosen yet / the chosen one no longer exists. */
  hasProduct: boolean;
  productMissing: boolean;
  /** The newest version (the last of the list) OF THE CHOSEN ENVIRONMENT (live; versions are numbered per environment), null = none. `version` is the plain number. */
  latest: VersionLike | null;
  /** Live only: the environment line the version joins ('' = none) and how to change it. Absent in mock mode (no picker). */
  environment?: string;
  setEnvironment?: (environment: string) => void;
  versions: 'ready' | 'loading' | 'error';
  retryVersions: () => void;
  findings: number;
  options: PickerOption[];
  chooseProduct: (id: string) => void;
  /** `expected` = the version string the card previewed (the mock stores it; live takes whatever the server answers). */
  save: (kind: VersionSaveKind, notes: string, expected: string) => Promise<SaveOutcome>;
  publish: (version: string) => Promise<PublishOutcome>;
  /** Live: does the report differ from what was last saved / loaded as a version? (evaluated on demand) */
  changedSinceSave: () => boolean;
}

/* ------------------------------------------------------------------ mock */
const latestOfMock = (productId: string): VersionLike | null => {
  const all = versionsOf(productId);
  const last = all[all.length - 1];
  return last ? { version: last.version, status: last.status } : null;
};

export function useMockCardSource(findings: number): CardSource {
  const [productId, setProductId] = useState(REPORT.productId);
  // What this card changed on the mock's server side: product id -> its newest version after a save or publish.
  const [overrides, setOverrides] = useState<Record<string, VersionLike>>({});
  const timer = useRef<number | undefined>(undefined);
  const product = PRODUCT_BY_ID.get(productId);
  const latest = overrides[productId] ?? latestOfMock(productId);
  const pause = useCallback(
    () =>
      new Promise<void>((resolve) => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(resolve, 900);
      }),
    [],
  );
  return {
    live: false,
    productId,
    productName: product?.name ?? productId,
    env: product?.env ?? null,
    hasProduct: true,
    productMissing: false,
    latest,
    versions: 'ready',
    retryVersions: () => undefined,
    findings,
    options: PRODUCTS.map((p) => ({ value: p.id, label: p.name, latest: overrides[p.id] ?? latestOfMock(p.id), owner: p.owner })),
    chooseProduct: setProductId,
    save: async (_kind, _notes, expected) => {
      await pause();
      setOverrides((o) => ({ ...o, [productId]: { version: expected, status: 'draft' } }));
      return { ok: true, version: expected };
    },
    publish: async (version) => {
      await pause();
      setOverrides((o) => ({ ...o, [productId]: { version, status: 'published' } }));
      return { ok: true };
    },
    changedSinceSave: () => false,
  };
}

/* ------------------------------------------------------------------ live */
export function useLiveCardSource(): CardSource {
  liveReportDoc.getState().hydrate();
  const productId = useStore(liveReportDoc, (s) => s.ctx.productId) ?? '';
  const findings = useStore(liveReportDoc, (s) => s.findings.length);
  // The rev only matters for `changedSinceSave`: subscribing re-renders the card when the report is edited beside it.
  useStore(liveReportDoc, (s) => s.rev);
  const products = useProducts();
  const vs = useVersions(productId || null);
  const summary = useMemo(() => products.data?.find((p) => p.id === productId), [products.data, productId]);
  const rows = vs.data;
  // The environment this save joins: the one of the version the report came from, else the one stage ticked in its details, else the newest version's.
  const loadedKey = useStore(liveReportDoc, (s) => s.ctx.loaded?.version ?? null);
  const reportEnv = useStore(liveReportDoc, (s) => s.meta.env);
  const [pickedEnv, setPickedEnv] = useState<{ productId: string; environment: string } | null>(null);
  const environment = pickedEnv && pickedEnv.productId === productId ? pickedEnv.environment : defaultSaveEnvironment(loadedKey, reportEnv, rows && rows.length > 0 ? (rows[rows.length - 1]?.environment ?? '') : '');
  const setEnvironment = useCallback((e: string) => setPickedEnv({ productId, environment: e }), [productId]);
  const last = rows ? inEnvironment(rows, environment).at(-1) : undefined;
  const latest = useMemo<VersionLike | null>(() => (last ? { version: last.number, status: last.status } : null), [last]);
  const { actions } = vs;

  const options = useMemo<PickerOption[]>(
    () => (products.data ?? []).map((p) => ({ value: p.id, label: p.name, latest: p.latestVersion && p.latestStatus ? { version: p.latestVersion, status: p.latestStatus } : null, owner: p.owner })),
    [products.data],
  );

  const chooseProduct = useCallback((id: string) => {
    liveReportDoc.getState().mutate((s) => (s.ctx.productId === id ? undefined : { ctx: { ...s.ctx, productId: id, loaded: null } }));
  }, []);

  const save = useCallback(
    async (kind: VersionSaveKind, notes: string): Promise<SaveOutcome> => {
      try {
        const { version } = await actions.save(kind, notes, environment);
        markReportSaved({ productId, version, status: 'draft' });
        return { ok: true, version: versionText(version), key: version };
      } catch (e) {
        if (isNoWorkingReport(e)) return { ok: false, issue: 'noReport' };
        const why = classifyVersionError('save', e);
        if (why === 'draftExists' || why === 'noDraft' || why === 'conflict') return { ok: false, issue: why };
        return { ok: false, issue: 'other', errorKey: messageKeyOf(e) };
      }
    },
    [actions, productId, environment],
  );

  const publish = useCallback(
    async (version: string): Promise<PublishOutcome> => {
      try {
        await actions.publish(version);
        // Only the status of the loaded version: edits made after the draft was saved are NOT in the published version, so the
        // saved baseline must not move.
        syncLoadedStatus(productId, version, 'published');
        return { ok: true };
      } catch (e) {
        if (classifyVersionError('publish', e) === 'alreadyPublished') return { ok: false, issue: 'already' };
        return { ok: false, issue: 'other', errorKey: messageKeyOf(e) };
      }
    },
    [actions, productId],
  );

  const changedSinceSave = useCallback(() => {
    const base = readBaseline(browserStorage);
    return base === null || base !== liveReportDoc.getState().hash();
  }, []);

  return {
    live: true,
    productId,
    productName: summary?.name ?? productId,
    env: summary?.env ?? null,
    hasProduct: productId !== '',
    productMissing: productId !== '' && products.status === 'ready' && !summary,
    latest,
    environment,
    setEnvironment,
    versions: !productId ? 'ready' : vs.status,
    retryVersions: vs.refetch,
    findings,
    options,
    chooseProduct,
    save,
    publish,
    changedSinceSave,
  };
}
