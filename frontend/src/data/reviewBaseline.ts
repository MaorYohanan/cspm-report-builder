import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { adaptVersionDetail, adaptVersions } from '../api/adapters';
import { useDataMode } from '../api/dataMode';
import { getVersion, listVersions } from '../api/endpoints';
import { useApiQuery } from '../api/queryClient';
import { qk } from '../api/queryKeys';
import { aiIssue, type AiIssue } from '../api/serverErrors';
import type { RegressionTrendRequest } from '../api/types';
import type { MessageKey } from '../i18n';
import { useAiSettings } from '../lib/aiSettings';
import { parseVersionKey, versionKey } from '../lib/versioning';
import { buildRegressionTrendBody, pickPriorVersion, versionZombies, type ZombieRow } from '../lib/report/html/regression';
import type { DocFinding } from '../lib/report/doc';
import { diffFindings, displaySeverity, type VersionDiffCore } from '../lib/versionDiff';
import type { Severity } from '../mocks';
import { trendApplies } from '../screens/report/_parts/reviewModel';
import { useScreenState } from '../screens/_lib/useScreenState';
import { aiIssueMessageKey, useAiCapabilities } from './ai';
import { useReportDoc } from './report/hooks';
import { REGRESSION_TREND_MAX_ITEMS, useReportPorts } from './report/ports';

/**
 * REVIEW BASELINE (G4): the live data of the "Baseline and regression" card of the Review step. A PREVIEW: it never blocks anything, never changes
 * what is exported (the main PDF has no regression chapter; the PDF of a stored MINOR version has one, built by `data/versionPdf.ts`) and never
 * writes anywhere. See `.plan/ui-upgrade/phase7-plan.md` (A.14, D "Baseline / regression", decision D6).
 *
 *  - The product's PUBLISHED versions are listed (`GET /api/products/<id>/versions`, shared cache with `useVersions`).
 *  - Versions are numbered per (product, environment) (item h): every version here is a version KEY (`lib/versioning.ts`: `1.0`, or `prod@1.0`), and the
 *    default baseline is searched ONLY in the environment of the loaded version (a report is never compared with another environment's line).
 *  - The default baseline is the legacy rule (`pickPriorVersion`): the highest published version strictly below the version the working report was
 *    loaded from (`ctx.loaded.version`, the SYSTEM version; `meta.reportVersion` is the typed form value and says nothing about it). When that rule
 *    finds nothing (a report not loaded from a version, or loaded from the oldest) the default is the product's LAST published version, unless it is the
 *    version being edited (user decision 2026-12-07). The user may still pick another one or "no comparison".
 *  - The picked baseline (`baselineVersion`) overrides the default for the preview only: a version string, `'none'` (no comparison), or undefined
 *    (the default). A version that is not a published one of this product is ignored.
 *  - The baseline snapshot is diffed against the WORKING findings (`diffFindings`: by id, severity-only changes); the zombies use the legacy
 *    rule (`detectZombies`: excepted in the baseline and not temporary, active now, matched by trimmed lowercase title).
 *  - The AI trend paragraph is written ON DEMAND only (`trend.run`, from a click): editor, AI on (`/api/health`), the report is a MINOR version (y > 0)
 *    compared with an older baseline, at least one zombie, every list at most 500. A failure (501 / 429 / 502 / network ...) leaves the table and
 *    reports `error` with a retry; nothing is ever sent automatically. Live mode only: in mock mode the hook is inert (`inactive`).
 */

/** What the card needs of a published version. */
export interface PublishedVersion {
  version: string;
  risk: number;
}

/** A finding that came back: the CURRENT finding's id / title / severity plus how the baseline had it (always the Hebrew legacy word `הוחרג`). */
export interface BaselineZombie {
  /** Unique within the list (ids can repeat or be empty). */
  key: string;
  id: string;
  title: string;
  severity: Severity;
  prevStatus: string;
}

export type BaselineStatus =
  /** Mock mode (the card uses its fixtures). */
  | 'inactive'
  | 'noProduct'
  | 'loadingVersions'
  | 'versionsError'
  /** The product has no published version: nothing to compare with. */
  | 'noPublished'
  /** The user chose "no comparison". */
  | 'none'
  /** There are published versions but no default and no pick. */
  | 'noBaseline'
  | 'loading'
  | 'error'
  | 'ready';

/** Why the trend cannot be written right now (`null` = it can). */
export type TrendBlock = 'notReady' | 'noVersion' | 'notMinor' | 'noZombies' | 'tooMany' | 'viewer' | 'aiOff' | 'aiChecking';

export type TrendStatus = 'idle' | 'working' | 'done' | 'error';

export interface BaselineTrend {
  status: TrendStatus;
  /** The paragraph (`done`; may be '' when the model answered nothing). */
  text: string | null;
  issue: AiIssue | null;
  /** i18n key of the failure (`error`). */
  messageKey: MessageKey | null;
  block: TrendBlock | null;
  /** The trend rule of the legacy version PDF holds (minor version, older baseline): independent of the role and the AI flag. */
  applies: boolean;
  /** Sends the request (one POST). A no-op while blocked. A second call cancels the first. */
  run: () => Promise<void>;
  cancel: () => void;
}

export interface BaselineCompare {
  status: BaselineStatus;
  /** The product's published versions, in save order (oldest first). */
  published: PublishedVersion[];
  /** The system version the working report was loaded from; null = a standalone report. */
  currentVersion: string | null;
  /** The legacy default, null when there is none. */
  defaultBaseline: string | null;
  /** The baseline in use (the pick, else the default); null for `none` / `noBaseline` / nothing to compare. */
  baseline: string | null;
  baselineRisk: number | null;
  diff: VersionDiffCore | null;
  zombies: BaselineZombie[];
  /** Re-reads what failed (the list or the baseline snapshot). */
  retry: () => void;
  trend: BaselineTrend;
}

const NO_BASELINE = 'none';

/** One number per findings array (the trend text is discarded when the findings it was written for change). */
const arrayIds = new WeakMap<object, number>();
let nextArrayId = 0;
const idOf = (o: object): number => {
  let id = arrayIds.get(o);
  if (id === undefined) {
    id = ++nextArrayId;
    arrayIds.set(o, id);
  }
  return id;
};

interface TrendState {
  key: string;
  status: TrendStatus;
  text: string | null;
  issue: AiIssue | null;
  messageKey: MessageKey | null;
}
const IDLE_TREND: TrendState = { key: '', status: 'idle', text: null, issue: null, messageKey: null };

const refOf = (f: DocFinding) => ({ id: f.id, title: f.title, severity: String(f.severity || '').toLowerCase() });

export function useBaselineCompare(productId: string | null | undefined, baselineVersion?: string | null): BaselineCompare {
  const live = useDataMode() === 'live';
  const product = productId ? productId : '';
  const { canWrite } = useScreenState();
  const caps = useAiCapabilities();
  const { exports } = useReportPorts();
  const findings = useReportDoc((s) => s.findings);
  const currentVersion = useReportDoc((s) => s.ctx.loaded?.version ?? null);

  // ---- the product's published versions
  const list = useApiQuery({ queryKey: qk.versions.list(product), queryFn: ({ signal }) => listVersions(product, signal), enabled: live && !!product });
  const published = useMemo<PublishedVersion[]>(() => (list.data && product ? adaptVersions(product, list.data).filter((v) => v.status === 'published').map((v) => ({ version: v.version, risk: v.risk })) : []), [list.data, product]);

  const defaultBaseline = useMemo(() => {
    // A report that was not loaded from a version: the last published version saved (any environment).
    if (!currentVersion) return published.at(-1)?.version ?? null;
    const cur = parseVersionKey(currentVersion);
    const rows = published.flatMap((p) => {
      const k = parseVersionKey(p.version);
      return k.environment === cur.environment ? [{ version: k.version, status: 'published' }] : [];
    });
    // The legacy rule first (the highest published version of the SAME environment below the loaded one); otherwise (a report loaded from the oldest)
    // that environment's LAST published version, unless it is the very version being edited (user decision 2026-12-07).
    const prior = pickPriorVersion(rows, cur.version);
    if (prior) return versionKey(cur.environment, prior);
    const last = pickPriorVersion(rows, '9999.9999');
    return last && last !== cur.version ? versionKey(cur.environment, last) : null;
  }, [published, currentVersion]);
  const isPublished = (v: string | null | undefined): v is string => !!v && published.some((p) => p.version === v);
  const explicitNone = baselineVersion === NO_BASELINE;
  const baseline = explicitNone ? null : isPublished(baselineVersion) ? baselineVersion : defaultBaseline;

  // ---- the baseline snapshot (same cache key as the Versions comparison)
  const snapshot = useApiQuery({ queryKey: qk.versions.detail(product, baseline ?? ''), queryFn: ({ signal }) => getVersion(product, baseline ?? '', signal), enabled: live && !!product && !!baseline });
  const rawBaseline = baseline ? snapshot.data : undefined;

  const diff = useMemo<VersionDiffCore | null>(() => {
    if (!rawBaseline) return null;
    return diffFindings(adaptVersionDetail(product, rawBaseline).findings, findings.map(refOf));
  }, [rawBaseline, findings, product]);

  const zombieRows = useMemo<Array<ZombieRow & { id?: unknown }>>(() => {
    if (!rawBaseline) return [];
    return versionZombies({ findings }, { findings: rawBaseline.findings }) as Array<ZombieRow & { id?: unknown }>;
  }, [rawBaseline, findings]);
  const zombies = useMemo<BaselineZombie[]>(
    () =>
      zombieRows.map((z, i) => ({
        key: `${i}`,
        id: typeof z.id === 'string' ? z.id : '',
        title: String(z.title ?? ''),
        severity: displaySeverity(String(z.severity ?? '').toLowerCase()),
        prevStatus: String(z.prevStatus ?? ''),
      })),
    [zombieRows],
  );

  // ---- status
  let status: BaselineStatus;
  if (!live) status = 'inactive';
  else if (!product) status = 'noProduct';
  else if (list.data === undefined) status = list.isError ? 'versionsError' : 'loadingVersions';
  else if (published.length === 0) status = 'noPublished';
  else if (explicitNone) status = 'none';
  else if (!baseline) status = 'noBaseline';
  else if (rawBaseline === undefined) status = snapshot.isError ? 'error' : 'loading';
  else status = 'ready';

  // ---- the trend, on demand
  const applies = !!baseline && !!currentVersion && trendApplies(parseVersionKey(baseline).version, parseVersionKey(currentVersion).version, true);
  const tooMany = findings.length > REGRESSION_TREND_MAX_ITEMS || (rawBaseline?.findings.length ?? 0) > REGRESSION_TREND_MAX_ITEMS || zombieRows.length > REGRESSION_TREND_MAX_ITEMS;
  const aiOff = !caps.aiEnabled || caps.status === 'off';
  let block: TrendBlock | null = null;
  if (status !== 'ready') block = 'notReady';
  else if (!currentVersion) block = 'noVersion';
  else if (!applies) block = 'notMinor';
  else if (zombieRows.length === 0) block = 'noZombies';
  else if (tooMany) block = 'tooMany';
  else if (!canWrite) block = 'viewer';
  else if (aiOff) block = 'aiOff';
  else if (caps.status === 'loading') block = 'aiChecking';

  const trendKey = `${product}|${baseline ?? ''}|${idOf(findings)}`;
  const [state, setState] = useState<TrendState>(IDLE_TREND);
  const ctl = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const latest = useRef({ block, trendKey, rawBaseline, findings, zombieRows, send: exports.regressionTrend });
  useEffect(() => {
    latest.current = { block, trendKey, rawBaseline, findings, zombieRows, send: exports.regressionTrend };
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      ctl.current?.abort();
    };
  }, []);
  // The baseline or the findings changed: an answer in flight is for something else.
  useEffect(() => {
    ctl.current?.abort();
    ctl.current = null;
  }, [trendKey]);

  const cancel = useCallback(() => {
    ctl.current?.abort();
    ctl.current = null;
    setState((s) => (s.status === 'working' ? IDLE_TREND : s));
  }, []);

  const run = useCallback(async (): Promise<void> => {
    const cur = latest.current;
    if (cur.block !== null || !cur.rawBaseline) return;
    ctl.current?.abort();
    const mine = new AbortController();
    ctl.current = mine;
    const key = cur.trendKey;
    // The same body as the legacy version PDF (`buildRegressionTrendBody`); the port drops a blank model and refuses a list over 500.
    const model = useAiSettings.getState().model;
    const body = buildRegressionTrendBody({ findings: cur.findings }, cur.rawBaseline, cur.zombieRows, model) as RegressionTrendRequest;
    setState({ key, status: 'working', text: null, issue: null, messageKey: null });
    try {
      const res = await cur.send(body, mine.signal);
      if (mine.signal.aborted || !alive.current) return;
      setState({ key, status: 'done', text: res.text.trim(), issue: null, messageKey: null });
    } catch (e) {
      if (mine.signal.aborted || !alive.current) return;
      const issue = aiIssue(e);
      const messageKey = aiIssueMessageKey(issue);
      if (messageKey === null) setState(IDLE_TREND);
      else setState({ key, status: 'error', text: null, issue, messageKey });
    } finally {
      if (ctl.current === mine) ctl.current = null;
    }
  }, []);

  const shown = state.key === trendKey ? state : IDLE_TREND;
  const trend = useMemo<BaselineTrend>(
    () => ({ status: shown.status, text: shown.text, issue: shown.issue, messageKey: shown.messageKey, block, applies, run, cancel }),
    [shown.status, shown.text, shown.issue, shown.messageKey, block, applies, run, cancel],
  );

  const retry = useCallback(() => {
    if (list.data === undefined) void list.refetch();
    else void snapshot.refetch();
  }, [list, snapshot]);

  const baselineRisk = (baseline ? published.find((p) => p.version === baseline)?.risk : undefined) ?? null;
  return { status, published, currentVersion, defaultBaseline, baseline, baselineRisk, diff, zombies, retry, trend };
}
