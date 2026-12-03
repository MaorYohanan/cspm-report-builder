import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useHrefFor } from '../../../app/hrefFor';
import { useI18n } from '../../../i18n';
import { useAiSettings } from '../../../lib/aiSettings';
import { Banner, Card, IdPill, ProgressBar, RiskTierBadge, SEV_BAR, SeverityBadge, Skeleton, Table, TierGauge, type TableColumn } from '../../../kit/data';
import { Button, Checkbox, Select, Textarea } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import { REPORT, RISK_TIER_THRESHOLDS, diffFor, riskBreakdown, riskTier, type Finding } from '../../../mocks';
import { AI_SUMMARY_VARIANTS, AI_TOPIC_SUGGESTIONS } from '../../../mocks/ext-report-core';
import { TitleText } from './common';
import { LIcon } from './icons';
import { liveReportDoc } from '../../../data/report/instances';
import { useExportOptions, useReportFindings, useReportStore } from '../../_lib';
import { useLiveDoc, useReportFacts } from '../../_lib/useReportFacts';
import { baselineVersions, linesToTopics, topicsToLines, trendApplies, zombiesFor } from './reviewModel';
import { useBaselineRows } from './useBaselineRows';
import { pickGolden5 } from './model';
import { READING } from './DetailTabs';

/** Timer that is cleared on unmount (the AI progress simulations). */
function useTimers() {
  const ids = useRef<number[]>([]);
  const clear = useCallback(() => {
    ids.current.forEach((i) => window.clearTimeout(i));
    ids.current = [];
  }, []);
  useEffect(() => clear, [clear]);
  const later = useCallback((fn: () => void, ms: number) => {
    ids.current.push(window.setTimeout(fn, ms));
  }, []);
  return { later, clear };
}

/* ------------------------------------------------------------------ risk score: why is it 55 */
export function RiskCard({ findings }: { findings: readonly Finding[] }) {
  const { t, n } = useI18n();
  const { rows, total, dismissed } = riskBreakdown(findings);
  const tier = riskTier(total);
  const [a, b, c] = RISK_TIER_THRESHOLDS;
  const bands: Array<{ tier: 1 | 2 | 3 | 4; range: string }> = [
    { tier: 1, range: `0–${n(a - 1)}` },
    { tier: 2, range: `${n(a)}–${n(b - 1)}` },
    { tier: 3, range: `${n(b)}–${n(c - 1)}` },
    { tier: 4, range: `${n(c)}+` },
  ];
  return (
    <Card headingLevel={2} title={t('scr.report-review.risk.title', { score: n(total) })} subtitle={t('scr.report-review.risk.subtitle')} bodyClassName="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-3">
        <span className="text-4xl leading-none font-bold text-heading tabular-nums">{n(total)}</span>
        <RiskTierBadge tier={tier} />
      </div>
      <TierGauge score={total} max={100} label={t('scr.report-review.risk.gauge')} />
      <table className="w-full text-md">
        <caption className="sr-only">{t('scr.report-review.risk.table')}</caption>
        <thead>
          <tr className="text-xs text-muted">
            <th scope="col" className="pb-1.5 text-start font-semibold">{t('findings.col.severity')}</th>
            <th scope="col" className="pb-1.5 text-start font-semibold">{t('scr.report-review.risk.formula')}</th>
            <th scope="col" className="w-1/3 pb-1.5 text-start font-semibold"><span className="sr-only">{t('scr.report-review.risk.share')}</span></th>
            <th scope="col" className="pb-1.5 text-end font-semibold">{t('scr.report-review.risk.points')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.severity} className="border-t border-hairline">
              <td className="py-2 pe-2">
                <SeverityBadge severity={r.severity} />
              </td>
              <td className="py-2 pe-2 text-muted tabular-nums">
                <bdi dir="ltr">
                  {n(r.count)} × {n(r.weight)}
                </bdi>
              </td>
              <td className="py-2 pe-3" aria-hidden="true">
                <span className="block h-2 overflow-hidden rounded-pill bg-sunken">
                  <span className={`block h-full rounded-pill ${SEV_BAR[r.severity]}`} style={{ inlineSize: `${total ? Math.max(r.points ? 4 : 0, (r.points / total) * 100) : 0}%` }} />
                </span>
              </td>
              <td className="py-2 text-end font-semibold text-heading tabular-nums">{n(r.points)}</td>
            </tr>
          ))}
          <tr className="border-t border-hairline">
            <td colSpan={3} className="py-2 pe-2 text-muted">
              {t('scr.report-review.risk.exceptions', { count: n(dismissed) })}
            </td>
            <td className="py-2 text-end font-semibold text-heading tabular-nums">{n(0)}</td>
          </tr>
          <tr className="border-t-2 border-hairline-strong">
            <th scope="row" colSpan={3} className="py-2 text-start font-semibold text-heading">
              {t('scr.report-review.risk.total')}
            </th>
            <td className="py-2 text-end text-lg font-bold text-heading tabular-nums">{n(total)}</td>
          </tr>
        </tbody>
      </table>
      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold text-muted">{t('scr.report-review.risk.bands')}</p>
        <ul className="grid grid-cols-4 gap-1.5">
          {bands.map((band) => (
            <li key={band.tier} className={`flex flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-center ${band.tier === tier ? 'border-heading bg-sunken' : 'border-hairline'}`} aria-current={band.tier === tier ? 'true' : undefined}>
              <RiskTierBadge tier={band.tier} />
              <span className="text-xs text-muted tabular-nums">
                <bdi dir="ltr">{band.range}</bdi>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-sm text-muted">{t('scr.report-review.risk.explain')}</p>
    </Card>
  );
}

/* ------------------------------------------------------------------ executive summary */
type AiPhase = 'idle' | 'working' | 'ready';
const STEPS = ['scr.report-review.summary.step1', 'scr.report-review.summary.step2', 'scr.report-review.summary.step3'] as const;

export function SummaryCard({ canWrite, approved, onApprovedChange }: { canWrite: boolean; approved: boolean; onApprovedChange: (v: boolean) => void }) {
  const { t, n } = useI18n();
  const aiEnabled = useAiSettings((st) => st.aiEnabled);
  const model = useAiSettings((st) => st.model);
  // Legacy guard (export.js 1171-1238): nothing to summarise without findings, and AI needs the server to have it (501 otherwise).
  const findingCount = useReportFindings().length;
  // MOCK: the text is local state mirrored into the flow store (the report card reads "summary present" from there).
  // LIVE: the text IS `meta.execSummary` of the working report; every other reader (readiness, the PDF) reads that one value.
  const live = useReportFacts().live;
  const docText = useLiveDoc((st) => st.meta.execSummary);
  const [localText, setLocalText] = useState(() => useReportStore.getState().summaryText ?? REPORT.execSummary);
  const setSummary = useReportStore((st) => st.setSummary);
  useEffect(() => {
    if (!live) setSummary(localText);
  }, [live, localText, setSummary]);
  const aiBlocked = live ? t('scr.report-live-a.review.aiNotConnected') : !aiEnabled ? t('scr.report.ai.off') : findingCount === 0 ? t('scr.report-review.summary.noFindings') : null;
  const text = live ? docText : localText;
  const setText = (value: string) => (live ? liveReportDoc.getState().setMeta({ execSummary: value }) : setLocalText(value));
  const [phase, setPhase] = useState<AiPhase>('idle');
  const [step, setStep] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [proposal, setProposal] = useState('');
  const { later, clear } = useTimers();

  const generate = () => {
    clear();
    setPhase('working');
    setStep(0);
    const next = attempt + 1;
    setAttempt(next);
    later(() => setStep(1), 600);
    later(() => setStep(2), 1200);
    later(() => {
      setProposal(AI_SUMMARY_VARIANTS[(next - 1) % AI_SUMMARY_VARIANTS.length] ?? '');
      setPhase('ready');
    }, 1800);
  };
  const edit = (value: string) => {
    setText(value);
    if (approved) onApprovedChange(false);
  };

  return (
    <Card headingLevel={2}
      title={t('scr.report-review.summary.title')}
      subtitle={t('scr.report-review.summary.subtitle')}
      actions={
        canWrite ? (
          <Button variant="secondary" size="sm" iconStart={<LIcon name="sparkle" size={14} />} onClick={generate} loading={phase === 'working'} disabled={aiBlocked !== null} {...(aiBlocked ? { title: aiBlocked } : {})}>
            {phase === 'idle' && attempt === 0 ? t('scr.report-review.summary.generate') : t('scr.report-review.summary.regenerate')}
          </Button>
        ) : undefined
      }
      bodyClassName="flex flex-col gap-4"
    >
      {phase === 'working' && (
        <div role="status" className="flex flex-col gap-2 rounded-md border border-hairline bg-sunken px-4 py-3" data-testid="summary-progress">
          <p className="text-sm font-medium text-heading">{t(STEPS[step] ?? STEPS[0])}</p>
          <ProgressBar value={(step + 1) * 33} label={t('scr.report-review.summary.generate')} />
        </div>
      )}
      {phase === 'ready' && (
        <div role="group" aria-label={t('scr.report-review.summary.proposal')} className="flex flex-col gap-3 rounded-md border border-accent bg-accent-tint px-4 py-3" data-testid="summary-proposal">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-heading">
            <LIcon name="sparkle" size={14} className="text-accent" />
            {t('scr.report-review.summary.proposal')}
          </p>
          <p dir="auto" className={`${READING} whitespace-pre-line`}>
            {proposal}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                edit(proposal);
                setPhase('idle');
              }}
            >
              {t('scr.report-review.summary.accept')}
            </Button>
            <Button size="sm" variant="secondary" onClick={generate}>
              {t('scr.report-review.summary.regenerate')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPhase('idle')}>
              {t('scr.report.ai.discard')}
            </Button>
          </div>
        </div>
      )}
      <Textarea
        aria-label={t('scr.report-review.summary.title')}
        rows={9}
        value={text}
        readOnly={!canWrite}
        onChange={(e) => edit(e.target.value)}
        dir="auto"
        className={READING}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-sm text-muted">
          <LIcon name="sparkle" size={14} />
          {aiBlocked ?? t('scr.report-review.summary.model', { model })}
        </p>
        <Checkbox checked={approved} disabled={!canWrite} onCheckedChange={onApprovedChange} label={t('scr.report-review.summary.approve')} />
      </div>
      <span className="sr-only" aria-live="polite">
        {t('scr.report-review.summary.words', { count: n(text.trim() ? text.trim().split(/\s+/).length : 0) })}
      </span>
    </Card>
  );
}

/* ------------------------------------------------------------------ key topics */
/**
 * Key topics are LINES (legacy textarea; the report builder prints one topic per line, decision 4 / parity gap C11): the
 * UI edits exactly that, one topic per line, so what you type is what the PDF shows.
 */
export function TopicsCard({ canWrite }: { canWrite: boolean }) {
  const { t, n } = useI18n();
  const aiEnabled = useAiSettings((st) => st.aiEnabled);
  // MOCK: local lines mirrored into the flow store. LIVE: the lines ARE `meta.keyTopics` (one topic per line, the legacy text).
  const live = useReportFacts().live;
  const docText = useLiveDoc((st) => st.meta.keyTopics);
  const [localText, setLocalText] = useState(() => topicsToLines(useReportStore.getState().topics ?? REPORT.keyTopics));
  const storeTopics = useReportStore((st) => st.setTopics);
  const text = live ? docText : localText;
  const setText = (next: string | ((cur: string) => string)) => {
    const value = typeof next === 'function' ? next(text) : next;
    if (live) liveReportDoc.getState().setMeta({ keyTopics: value });
    else setLocalText(value);
  };
  const topics = linesToTopics(text);
  useEffect(() => {
    if (!live) storeTopics(linesToTopics(localText));
  }, [live, localText]); // eslint-disable-line react-hooks/exhaustive-deps
  const [suggestions, setSuggestions] = useState(live ? [] : AI_TOPIC_SUGGESTIONS);
  const addLine = (line: string) => setText((cur) => (cur.trim() ? `${cur.replace(/\s+$/, '')}\n${line}` : line));
  return (
    <Card headingLevel={2} title={t('scr.report-review.topics.title')} subtitle={t('scr.report-review.topics.subtitle', { count: n(topics.length) })} bodyClassName="flex flex-col gap-4">
      {canWrite && suggestions.length > 0 && aiEnabled && (
        <div className="flex flex-col gap-2" role="group" aria-label={t('scr.report-review.topics.suggestions')}>
          <p className="flex items-center gap-1.5 text-xs font-semibold text-muted">
            <LIcon name="sparkle" size={13} />
            {t('scr.report-review.topics.suggestions')}
          </p>
          <ul className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => {
                    addLine(`${s.title}: ${s.body}`);
                    setSuggestions((l) => l.filter((x) => x.id !== s.id));
                  }}
                  className="kit-focus inline-flex items-center gap-1.5 rounded-pill border border-accent bg-accent-tint px-3 py-1 text-sm font-medium text-heading hover:bg-hover [--kit-radius:var(--radius-pill)]"
                >
                  <Icon name="plus" width={13} height={13} />
                  {s.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {canWrite && !aiEnabled && <p className="text-xs text-muted">{t('scr.report.ai.off')}</p>}
      <Textarea aria-label={t('scr.report-review.topics.title')} rows={6} value={text} readOnly={!canWrite} onChange={(e) => setText(e.target.value)} dir="auto" placeholder={t('scr.report-review.topics.placeholder')} className={READING} />
      <p className="text-xs text-muted">{t('scr.report-review.topics.linesHint')}</p>
    </Card>
  );
}

/* ------------------------------------------------------------------ Golden 5 */
/**
 * Golden 5: AUTOMATIC and read-only (decision 4). The report builder takes no input here, so there is nothing to pin,
 * reorder or exclude: the card previews exactly what the PDF will print (the top 5 findings without an exception, by severity).
 * The only control is whether the chapter is included, and that lives in the Export step (one place for the export options).
 */
export function GoldenCard() {
  const { t, n } = useI18n();
  const hrefFor = useHrefFor();
  const reportFindings = useReportFindings();
  const [options] = useExportOptions();
  const byId = new Map(reportFindings.map((f) => [f.id, f]));
  const picked = pickGolden5(reportFindings);
  return (
    <Card headingLevel={2} title={t('scr.report-review.golden.title')} subtitle={t('scr.report-review.golden.subtitle')} bodyClassName="flex flex-col gap-4">
      {!options.golden5 && (
        <div data-testid="golden-off">
          <Banner tone="info" action={<AppLink to={hrefFor('report-export')} className="kit-focus rounded-xs text-sm font-medium text-accent underline underline-offset-2">{t('scr.report-review.options.edit')}</AppLink>}>
            {t('scr.report-review.golden.off')}
          </Banner>
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_240px] gap-5">
        <ol className="flex flex-col gap-1.5" aria-label={t('scr.report-review.golden.title')} data-testid="golden-list">
          {picked.map((id, i) => {
            const f = byId.get(id);
            if (!f) return null;
            return (
              <li key={id} className="flex items-center gap-2 rounded-md border border-hairline-strong bg-surface py-1.5 ps-2 pe-2">
                <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-pill bg-heading text-xs font-bold text-surface">
                  {n(i + 1)}
                </span>
                <span aria-hidden="true" className={`h-5 w-1 shrink-0 rounded-pill ${SEV_BAR[f.severity]}`} />
                <TitleText className="flex-1 text-md text-ink">{f.title}</TitleText>
                <IdPill className="hidden text-xs @2xl:inline-block">{f.id}</IdPill>
              </li>
            );
          })}
          {picked.length === 0 && <li className="text-md text-muted">{t('scr.report-review.golden.none')}</li>}
        </ol>
        <div aria-label={t('scr.report-review.golden.preview')} role="group" className="flex flex-col gap-2" data-testid="golden-preview">
          <p className="text-xs font-semibold text-muted">{t('scr.report-review.golden.preview')}</p>
          <div className="flex flex-col gap-2 rounded-sm border border-hairline-strong bg-raised p-3 shadow-2">
            <span className="h-1 w-1/2 rounded-pill bg-accent" aria-hidden="true" />
            <p className="text-sm font-bold text-heading">{t('scr.report-review.golden.previewTitle')}</p>
            <ol className="flex flex-col gap-1.5">
              {picked.map((id, i) => {
                const f = byId.get(id);
                return f ? (
                  <li key={id} className="flex items-center gap-1.5 text-xs text-ink">
                    <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-pill ${SEV_BAR[f.severity]}`} />
                    <span className="font-semibold tabular-nums">{n(i + 1)}.</span>
                    <TitleText>{f.title}</TitleText>
                  </li>
                ) : null;
              })}
            </ol>
          </div>
        </div>
      </div>
      <p className="text-sm text-muted">{t('scr.report-review.golden.auto')}</p>
    </Card>
  );
}

/* ------------------------------------------------------------------ report options */
/**
 * READ-ONLY summary of the export options. Language, severity sort, Golden 5 and the regression chapter are ONE setting
 * (`useExportOptions`) and the Export step is the only place that edits it (parity gap A18 / C1).
 */
export function OptionsCard() {
  const { t } = useI18n();
  const hrefFor = useHrefFor();
  const [options] = useExportOptions();
  const on = (v: boolean) => (v ? t('scr.report-review.options.on') : t('scr.report-review.options.off'));
  const rows: Array<{ id: string; label: string; value: string }> = [
    { id: 'language', label: t('scr.report-review.options.language'), value: options.language === 'he' ? t('scr.report-details.lang.he') : t('scr.report-details.lang.en') },
    { id: 'sort', label: t('scr.report-review.options.sort'), value: on(options.severitySort) },
    { id: 'golden5', label: t('scr.report-review.golden.title'), value: on(options.golden5) },
    { id: 'regression', label: t('scr.report-review.options.regression'), value: on(options.regressionChapter) },
  ];
  return (
    <Card
      headingLevel={2}
      title={t('scr.report-review.options.title')}
      subtitle={t('scr.report-review.options.readOnly')}
      actions={
        <AppLink to={hrefFor('report-export')} className="kit-focus inline-flex items-center gap-1 rounded-xs text-sm font-medium text-accent underline underline-offset-2">
          {t('scr.report-review.options.edit')}
          <Icon name="external-link" width={14} height={14} />
        </AppLink>
      }
      bodyClassName="flex flex-col gap-3"
    >
      <dl className="grid grid-cols-2 gap-3 @2xl:grid-cols-4" data-testid="options-summary">
        {rows.map((r) => (
          <div key={r.id} data-option={r.id} className="flex min-w-0 flex-col gap-0.5 rounded-md border border-hairline bg-sunken px-3 py-2">
            <dt className="text-xs font-semibold text-muted">{r.label}</dt>
            <dd className="text-md font-semibold text-heading">{r.value}</dd>
          </div>
        ))}
      </dl>
      {options.language === 'en' && <p className="text-xs text-muted">{t('scr.report-review.options.enNote')}</p>}
    </Card>
  );
}

/* ------------------------------------------------------------------ baseline / regression (G4) */
type TrendPhase = 'ready' | 'loading' | 'fail';

export function BaselineCard({ canWrite, baseline, onBaselineChange, forceTrend }: { canWrite: boolean; baseline: string; onBaselineChange: (v: string) => void; forceTrend?: TrendPhase | null }) {
  const { t, n } = useI18n();
  const facts = useReportFacts();
  const reportFindings = useReportFindings();
  const versions = useBaselineRows();
  const baseVersion = versions.find((v) => v.version === baseline);
  const current = versions.find((v) => v.version === facts.version);
  // The comparison, the zombie list and the AI paragraph are fixture-backed until Phase 7: a live page shows a dash / none, never fixture data.
  const diff = !facts.live && baseline && baseline !== 'none' ? diffFor(REPORT.productId, baseline, facts.version) : undefined;
  const zombies = !facts.live && baseline && baseline !== 'none' ? zombiesFor(reportFindings) : [];
  const applies = baseline !== 'none' && trendApplies(baseline, facts.version);
  const [phase, setPhase] = useState<TrendPhase>(forceTrend ?? 'ready');
  const { later, clear } = useTimers();

  const regenerate = () => {
    clear();
    setPhase('loading');
    later(() => setPhase(forceTrend === 'fail' ? 'fail' : 'ready'), 1200);
  };

  const columns: TableColumn<ReturnType<typeof zombiesFor>[number]>[] = [
    { id: 'id', header: t('findings.col.id'), cell: (z) => <IdPill>{z.finding.id}</IdPill> },
    { id: 'title', header: t('findings.col.title'), cell: (z) => <bdi dir="auto" className="block max-w-[34ch] truncate">{z.finding.title}</bdi> },
    { id: 'sev', header: t('findings.col.severity'), cell: (z) => <SeverityBadge severity={z.finding.severity} /> },
    { id: 'last', header: t('scr.report-review.baseline.lastOpen'), cell: (z) => <span className="tabular-nums">v{z.lastOpenIn}</span> },
    { id: 'closed', header: t('scr.report-review.baseline.closedIn'), cell: (z) => <span className="tabular-nums">v{z.closedIn}</span> },
  ];

  const stat = (label: string, value: ReactNode) => (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-md border border-hairline bg-sunken px-3 py-2">
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd className="text-xl font-bold text-heading tabular-nums">{value}</dd>
    </div>
  );

  return (
    <Card headingLevel={2} title={t('scr.report-review.baseline.title')} subtitle={t('scr.report-review.baseline.subtitle')} bodyClassName="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex min-w-48 flex-col gap-1.5">
          <label id="baseline-label" className="text-sm font-medium text-heading">
            {t('scr.report-review.baseline.pick')}
          </label>
          <Select
            aria-label={t('scr.report-review.baseline.pick')}
            value={baseline}
            disabled={!canWrite}
            onValueChange={onBaselineChange}
            options={[...baselineVersions(versions).map((v) => ({ value: v, label: `v${v}`, description: versions.find((x) => x.version === v)?.date })), { value: 'none', label: t('scr.report-review.baseline.none') }]}
          />
        </div>
        {baseVersion && current && (
          <p className="pb-2 text-md text-muted">
            {t('scr.report-review.baseline.riskMove', { from: n(baseVersion.risk), to: n(current.risk) })}
          </p>
        )}
      </div>

      {baseline === 'none' ? (
        <Banner tone="warning">{t('scr.report-review.baseline.noneWarn')}</Banner>
      ) : (
        <>
          <dl className="grid grid-cols-4 gap-3">
            {stat(t('scr.report-review.baseline.new'), diff ? n(diff.added.length) : '—')}
            {stat(t('scr.report-review.baseline.fixed'), diff ? n(diff.removed.length) : '—')}
            {stat(t('scr.report-review.baseline.changed'), diff ? n(diff.changed.length) : '—')}
            {stat(t('scr.report-review.baseline.zombies'), n(zombies.length))}
          </dl>

          <section aria-labelledby="zombies-title" className="flex flex-col gap-2">
            <h3 id="zombies-title" className="text-md font-semibold text-heading">
              {t('scr.report-review.baseline.zombiesTitle')}
            </h3>
            <p className="text-sm text-muted">{t('scr.report-review.baseline.zombiesHint')}</p>
            <div className="overflow-hidden rounded-md border border-hairline">
              <Table data={zombies} columns={columns} getRowId={(z) => z.finding.id} caption={t('scr.report-review.baseline.zombiesTitle')} emptyState={<p className="px-4 py-6 text-center text-md text-muted">{t('scr.report-review.baseline.zombiesNone')}</p>} />
            </div>
          </section>

          <section aria-labelledby="trend-title" className="flex flex-col gap-3 rounded-md border border-hairline bg-sunken px-4 py-3" data-testid="trend">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="trend-title" className="flex items-center gap-1.5 text-md font-semibold text-heading">
                <LIcon name="sparkle" size={15} className="text-accent" />
                {t('scr.report-review.baseline.trendTitle')}
              </h3>
              {canWrite && applies && (
                <Button size="sm" variant="secondary" onClick={regenerate} loading={phase === 'loading'}>
                  {t('scr.report-review.baseline.trendRegenerate')}
                </Button>
              )}
            </div>
            {!applies ? (
              <Banner tone="info">{t('scr.report-review.baseline.trendMajor', { baseline: `v${baseline}`, current: `v${facts.version}` })}</Banner>
            ) : phase === 'loading' ? (
              <div role="status" aria-busy="true" className="flex flex-col gap-2">
                <span className="sr-only">{t('scr.report-review.baseline.trendLoading')}</span>
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-4/5" />
              </div>
            ) : phase === 'fail' ? (
              <Banner tone="danger" title={t('scr.report-review.baseline.trendFail')} action={<Button size="sm" variant="secondary" onClick={regenerate}>{t('scr.state.retry')}</Button>}>
                {t('scr.report-review.baseline.trendFailBody')}
              </Banner>
            ) : (
              <p dir="auto" className={`${READING} whitespace-pre-line`}>
                {diff?.narrative ?? t('scr.report-review.baseline.trendNone')}
              </p>
            )}
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <Icon name="info" width={13} height={13} />
              {t('scr.report-review.baseline.trendNote')}
            </p>
          </section>
        </>
      )}
    </Card>
  );
}

