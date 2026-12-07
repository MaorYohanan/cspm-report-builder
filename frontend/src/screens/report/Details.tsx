import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import { useProductInput } from '../../data/products';
import { useReadinessInputs, useReportActions, useReportDoc } from '../../data/report/hooks';
import { useI18n } from '../../i18n';
import { applyDefaults, clearDefaults, readDefaults, todayDDMMYYYY, writeDefaults } from '../../lib/report/defaults';
import { productPrefillPatch, type ProductChoice } from '../../lib/report/productPrefill';
import { Banner } from '../../kit/data';
import { Button } from '../../kit/forms';
import { SaveStatus, type SaveState } from '../../kit/layout';
import { confirm, DropdownMenu, toast, type MenuEntry } from '../../kit/overlays';
import { FINDINGS, REPORT } from '../../mocks';
import { ReportLayout } from '../_layouts';
import { StateGate, useReportStore, useScreenState } from '../_lib';
import { useStartNewReport } from '../_lib/reportSession';
import { useRiskLabel } from '../_lib/useRiskAuto';
import { CoverPreview } from './_parts/CoverPreview';
import { COVER_MAX_DATA_URL_CHARS, dataUrlToFile, fileToDataUrl } from './_parts/coverImage';
import {
  CLOUD_OTHER,
  INITIAL_DEFAULTS,
  blankDetails,
  cloudIsFreeText,
  completeness,
  detailsPatch,
  initialDetails,
  metaToDetails,
  parseDetails,
  pickDefaults,
  serializeDetails,
  today,
  validateDetails,
  type DefaultsBag,
  type DetailsValues,
  type FieldKey,
} from './_parts/detailsModel';
import { DetailsForm, DetailsSkeleton } from './_parts/DetailsForm';
import { LIcon } from './_parts/icons';
import { ReportTargetGroup } from './_parts/ReportTargetGroup';
import { APP_TIME_ZONE } from '../../lib/tz';

/** Step 1: the report's client, dates and branding, grouped; completeness feeds the stepper; the cover preview updates live. */
export function Details() {
  return useDataMode() === 'live' ? <DetailsLive /> : <DetailsMock />;
}

/* ------------------------------------------------------------------ mock (design review): local form state */
function DetailsMock() {
  const { t, n, date } = useI18n();
  const { canWrite } = useScreenState();
  const [v, setV] = useState<DetailsValues>(() => parseDetails(useReportStore.getState().detailsDraft) ?? initialDetails());
  const [touched, setTouched] = useState<ReadonlySet<FieldKey>>(new Set());
  const [defaults, setDefaults] = useState<DefaultsBag | null>(INITIAL_DEFAULTS);
  const [save, setSave] = useState<{ state: SaveState; at: string }>({ state: 'saved', at: date(REPORT.savedAt, { timeStyle: 'short', timeZone: APP_TIME_ZONE }) });
  const timer = useRef<number | undefined>(undefined);
  const cancelTimer = useCallback(() => window.clearTimeout(timer.current), []);
  useEffect(() => cancelTimer, [cancelTimer]);

  const touch = (k: FieldKey) => setTouched((s) => (s.has(k) ? s : new Set([...s, k])));
  const set = (patch: Partial<DetailsValues>) => {
    setV((cur) => ({ ...cur, ...patch }));
    setSave((s) => ({ ...s, state: 'saving' }));
    cancelTimer();
    timer.current = window.setTimeout(() => setSave({ state: 'saved', at: date(new Date(), { timeStyle: 'short' }) }), 700);
  };

  const errors = validateDetails(v, touched);
  const { missing } = useMemo(() => completeness(v), [v]);

  // The report card (every step) reads completeness from the report store: Details only writes it.
  const setDetails = useReportStore((s) => s.setDetails);
  useEffect(() => {
    setDetails({ missing: missing.map(({ key, label }) => ({ key, label })), client: v.client, version: v.version, draft: serializeDetails(v) });
  }, [v, missing, setDetails]);

  const defaultsItems: MenuEntry[] = [
    {
      id: 'save',
      label: t('scr.report-details.defaults.save'),
      onSelect: () => {
        setDefaults(pickDefaults(v));
        toast.success(t('scr.report-details.defaults.saved'));
      },
    },
    {
      id: 'load',
      label: t('scr.report-details.defaults.load'),
      disabled: !defaults,
      onSelect: () => {
        if (defaults) set(defaults);
        toast.success(t('scr.report-details.defaults.loaded'));
      },
    },
    {
      id: 'clear',
      label: t('scr.report-details.defaults.clear'),
      destructive: true,
      disabled: !defaults,
      onSelect: () => {
        setDefaults(null);
        toast.info(t('scr.report-details.defaults.cleared'));
      },
    },
  ];

  const newReport = async () => {
    const ok = await confirm({
      title: t('scr.report-details.new.title'),
      message: [t('scr.report-details.new.lose'), { list: [t('scr.report-details.new.loseDetails'), t('scr.report-details.new.loseFindings', { count: n(FINDINGS.length) }), t('scr.report-details.new.loseSummary')] }, t('scr.report-details.new.keep')],
      danger: true,
      confirmLabel: t('scr.report-details.new.confirm'),
      cancelLabel: t('common.cancel'),
    });
    if (!ok) return;
    setV(blankDetails());
    setTouched(new Set());
    toast.success(t('scr.report-details.new.done'));
  };

  const actions = canWrite ? (
    <>
      <SaveStatus state={save.state} savedAt={save.at} className="me-2" />
      <DropdownMenu
        align="end"
        aria-label={t('scr.report-details.defaults.label')}
        items={defaultsItems}
        trigger={
          <Button variant="secondary" iconEnd={<LIcon name="chevronDown" size={14} />}>
            {t('scr.report-details.defaults.label')}
          </Button>
        }
      />
      <Button variant="secondary" className="text-danger" iconStart={<LIcon name="trash" size={16} />} onClick={() => void newReport()}>
        {t('scr.report-details.new.button')}
      </Button>
    </>
  ) : (
    <SaveStatus state="saved" savedAt={save.at} />
  );

  return (
    <ReportLayout current="details" description={t('scr.report-details.description')} actions={actions} railSections={[{ id: 'cover', title: t('scr.report-details.rail.title'), content: <CoverPreview v={v} /> }]}>
      <StateGate skeleton={<DetailsSkeleton />} onRetry={() => window.location.reload()}>
        <DetailsForm v={v} set={set} touch={touch} errors={errors} missing={missing} ro={!canWrite} today={today} />
      </StateGate>
    </ReportLayout>
  );
}

/* ------------------------------------------------------------------ live: the form IS the working report's meta */
const localStorageOrNull = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/**
 * The live Details step. Nothing is copied into component state: the form is derived from `meta` on every render
 * (`metaToDetails`) and an edit writes back only the fields it touched (`detailsPatch`), so a saved text this screen cannot
 * read as a form value (a free-text scan range, a risk text in another wording, a cloud such as `multi-cloud`) survives
 * untouched until that very field is edited. Viewers see the same form read only (decision D5).
 */
function DetailsLive() {
  const { t } = useI18n();
  const { canWrite } = useScreenState();
  const meta = useReportDoc((s) => s.meta);
  const ctx = useReportDoc((s) => s.ctx);
    const { detailsMissing } = useReadinessInputs();
  const actions = useReportActions();
  const riskLabel = useRiskLabel();
  const [touched, setTouched] = useState<ReadonlySet<FieldKey>>(new Set());
  const [defaultsRev, setDefaultsRev] = useState(0);
  const [otherOpen, setOtherOpen] = useState(() => cloudIsFreeText(meta.cloud));

  // A report started FROM A PRODUCT ("new check" on the product page arrives with ?forProduct=<id>): the report becomes that product's report and the
  // empty details are filled from it (client = the product name, scanned ids, environment, the saved defaults, today). The step is still shown
  // so the user reviews it; what is still missing keeps its "missing" mark. User request 2026-12-07, item g.
  const [search, setSearch] = useSearchParams();
  const forProduct = canWrite ? search.get('forProduct') : null;
  const product = useProductInput(forProduct);
  const [filledFrom, setFilledFrom] = useState<string | null>(null);
  const filledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!forProduct || filledFor.current === forProduct || product.status !== 'ready' || !product.data) return;
    filledFor.current = forProduct;
    const facts = product.data;
    // The answer of the "new check" dialog (`subs` = comma-joined ids, `env` = a stage or 'none'); absent when the link came without the dialog.
    const subsParam = search.get('subs');
    const envParam = search.get('env');
    const chosen: ProductChoice = {
      ...(subsParam ? { subscriptionIds: subsParam.split(',').map((x) => x.trim()).filter(Boolean) } : {}),
      ...(envParam ? { env: envParam === 'none' ? '' : envParam } : {}),
    };
    let applied = false;
    actions.mutate((s) => {
      // Only when it cannot take something away: the report has no product yet, is already this product's, or is still empty.
      const same = s.ctx.productId === forProduct;
      if (!same && s.ctx.productId && s.findings.length > 0) return;
      const st = localStorageOrNull();
      const saved = st ? readDefaults(st) : null;
      const patch = productPrefillPatch(s.meta, facts, saved && saved.kind === 'ok' ? saved.defaults : null, todayDDMMYYYY(), !same && !!s.ctx.productId, chosen);
      applied = true;
      return { meta: { ...s.meta, ...patch }, ctx: { ...s.ctx, productId: forProduct } };
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot reaction to the product arriving from the server (an external system), not derivable state
    if (applied) setFilledFrom(facts.name);
    // The link did its job; a refresh must not run it again over the user's edits.
    setSearch((prev) => {
      const copy = new URLSearchParams(prev);
      copy.delete('forProduct');
      copy.delete('subs');
      copy.delete('env');
      return copy;
    }, { replace: true });
  }, [forProduct, product.status, product.data, actions, setSearch, search]);

  const coverFile = useMemo(() => dataUrlToFile(meta.coverImage), [meta.coverImage]);
  const read = useMemo(() => metaToDetails(meta, ctx, coverFile), [meta, ctx, coverFile]);
  const errors = validateDetails(read.values, touched);
  const touch = (k: FieldKey) => setTouched((s) => (s.has(k) ? s : new Set([...s, k])));

  const setCover = (file: File | null) => {
    if (!file) {
      actions.setMeta({ coverImage: null });
      return;
    }
    fileToDataUrl(file).then(
      (url) => {
        if (url.length > COVER_MAX_DATA_URL_CHARS) toast.error(t('scr.report-live-a.cover.tooLarge'));
        else actions.setMeta({ coverImage: url });
      },
      () => toast.error(t('scr.report-live-a.cover.unreadable')),
    );
  };

  const set = (patch: Partial<DetailsValues>) => {
    const { coverImage, ...rest } = patch;
    if ('coverImage' in patch) setCover(coverImage ?? null);
    if (Object.keys(rest).length === 0) return;
    actions.mutate((s) => {
      const p = detailsPatch(s.meta, rest, riskLabel);
      return { meta: { ...s.meta, ...p.meta }, ...(p.ctx ? { ctx: { ...s.ctx, ...p.ctx } } : {}) };
    });
  };

  const onCloudChoice = (choice: string) => {
    if (choice === CLOUD_OTHER) {
      setOtherOpen(true);
      // A known cloud is replaced by the (empty) free text; a free text already typed stays.
      if (!cloudIsFreeText(meta.cloud)) actions.setMeta({ cloud: '' });
    } else {
      setOtherOpen(false);
      actions.setMeta({ cloud: choice });
    }
  };

  /* ---- defaults: the 12 legacy fields under the legacy key (also read by the legacy app) */
  const hasDefaults = useMemo(() => {
    const st = localStorageOrNull();
    return st ? readDefaults(st).kind === 'ok' : false;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `defaultsRev` is the "storage changed" signal
  }, [defaultsRev]);
  const defaultsItems: MenuEntry[] = [
    {
      id: 'save',
      label: t('scr.report-details.defaults.save'),
      onSelect: () => {
        const st = localStorageOrNull();
        if (st && writeDefaults(st, meta)) toast.success(t('scr.report-live-a.defaults.saved'));
        else toast.error(t('scr.report-live-a.defaults.failed'));
        setDefaultsRev((r) => r + 1);
      },
    },
    {
      id: 'load',
      label: t('scr.report-details.defaults.load'),
      disabled: !hasDefaults,
      onSelect: () => {
        const st = localStorageOrNull();
        const d = st ? readDefaults(st) : null;
        if (!d || d.kind !== 'ok') {
          toast.error(t('scr.report-live-a.defaults.failed'));
          return;
        }
        actions.mutate((s) => ({ meta: applyDefaults(s.meta, d.defaults) }));
        setOtherOpen(cloudIsFreeText(d.defaults.cloud ?? meta.cloud));
        toast.success(t('scr.report-details.defaults.loaded'));
      },
    },
    {
      id: 'clear',
      label: t('scr.report-details.defaults.clear'),
      destructive: true,
      disabled: !hasDefaults,
      onSelect: () => {
        const st = localStorageOrNull();
        if (st && clearDefaults(st)) toast.info(t('scr.report-details.defaults.cleared'));
        else toast.error(t('scr.report-live-a.defaults.failed'));
        setDefaultsRev((r) => r + 1);
      },
    },
  ];

  const startNew = useStartNewReport();
  const newReport = () =>
    startNew(() => {
      setTouched(new Set());
      setOtherOpen(false);
    });

  const headerActions = canWrite ? (
    <>
      <DropdownMenu
        align="end"
        aria-label={t('scr.report-details.defaults.label')}
        items={defaultsItems}
        trigger={
          <Button variant="secondary" iconEnd={<LIcon name="chevronDown" size={14} />}>
            {t('scr.report-details.defaults.label')}
          </Button>
        }
      />
      <Button variant="secondary" className="text-danger" iconStart={<LIcon name="trash" size={16} />} onClick={() => void newReport()}>
        {t('scr.report-details.new.button')}
      </Button>
    </>
  ) : undefined;

  return (
    <ReportLayout current="details" description={t('scr.report-details.description')} {...(headerActions ? { actions: headerActions } : {})} railSections={[{ id: 'cover', title: t('scr.report-details.rail.title'), content: <CoverPreview v={read.values} /> }]}>
      <StateGate skeleton={<DetailsSkeleton />} onRetry={() => window.location.reload()}>
        {filledFrom !== null && (
          <Banner tone="info" title={t('scr.report-details.fromProduct.title', { product: filledFrom })} className="mb-4">
            {t('scr.report-details.fromProduct.body')}
          </Banner>
        )}
        <DetailsForm
          v={read.values}
          set={set}
          touch={touch}
          errors={errors}
          missing={detailsMissing}
          ro={!canWrite}
          today={() => new Date()}
          live={{
            rawRange: read.rawRange,
            customRisk: read.customRisk,
            cloudOther: otherOpen,
            onCloudChoice,
            target: <ReportTargetGroup productId={ctx.productId} readOnly={!canWrite} onChange={(productId) => actions.setCtx({ productId })} />,
          }}
        />
      </StateGate>
    </ReportLayout>
  );
}
