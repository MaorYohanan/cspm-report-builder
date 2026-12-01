import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { Banner, Card, IdPill, ProgressBar, RiskTierBadge, SEV_BAR, SeverityBadge, Skeleton, Table, TierGauge, type TableColumn } from '../../../kit/data';
import { Button, Checkbox, IconButton, Input, SegmentedControl, Select, Switch, Textarea } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { FINDINGS, REPORT, RISK_TIER_THRESHOLDS, diffFor, riskBreakdown, riskTier, versionsOf, type Finding, type KeyTopic } from '../../../mocks';
import { AI_MODEL, AI_SUMMARY_VARIANTS, AI_TOPIC_SUGGESTIONS } from '../../../mocks/ext-report-core';
import { TitleText } from './common';
import { LIcon } from './icons';
import { useReportFindings, useReportStore } from '../../_lib';
import { baselineVersions, goldenIds, initialGolden, trendApplies, zombiesFor, type GoldenRow } from './reviewModel';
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
export function RiskCard({ findings = FINDINGS }: { findings?: readonly Finding[] }) {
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
  const [text, setText] = useState(() => useReportStore.getState().summaryText ?? REPORT.execSummary);
  const setSummary = useReportStore((st) => st.setSummary);
  // The report card reads "summary present" from the store: this card only mirrors its text.
  useEffect(() => setSummary(text), [text, setSummary]);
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
          <Button variant="secondary" size="sm" iconStart={<LIcon name="sparkle" size={14} />} onClick={generate} loading={phase === 'working'}>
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
        showCounter
        maxLength={2000}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-sm text-muted">
          <LIcon name="sparkle" size={14} />
          {t('scr.report-review.summary.model', { model: AI_MODEL })}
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
export function TopicsCard({ canWrite }: { canWrite: boolean }) {
  const { t, n } = useI18n();
  const [topics, setTopics] = useState<KeyTopic[]>(() => (useReportStore.getState().topics ?? REPORT.keyTopics).map((k) => ({ ...k })));
  const storeTopics = useReportStore((st) => st.setTopics);
  useEffect(() => storeTopics(topics), [topics, storeTopics]);
  const [suggestions, setSuggestions] = useState(AI_TOPIC_SUGGESTIONS);
  const patch = (id: string, p: Partial<KeyTopic>) => setTopics((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const move = (i: number, d: number) =>
    setTopics((l) => {
      const j = i + d;
      if (j < 0 || j >= l.length) return l;
      const next = [...l];
      [next[i], next[j]] = [next[j] as KeyTopic, next[i] as KeyTopic];
      return next;
    });
  return (
    <Card headingLevel={2}
      title={t('scr.report-review.topics.title')}
      subtitle={t('scr.report-review.topics.subtitle', { count: n(topics.length) })}
      actions={
        canWrite ? (
          <Button size="sm" variant="secondary" iconStart={<Icon name="plus" width={14} height={14} />} onClick={() => setTopics((l) => [...l, { id: `kt-new-${l.length + 1}-${Date.now()}`, title: '', body: '' }])}>
            {t('scr.report-review.topics.add')}
          </Button>
        ) : undefined
      }
      bodyClassName="flex flex-col gap-4"
    >
      {canWrite && suggestions.length > 0 && (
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
                    setTopics((l) => [...l, { id: `kt-${s.id}`, title: s.title, body: s.body }]);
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
      <ol className="flex flex-col gap-3">
        {topics.map((k, i) => (
          <li key={k.id} className="flex gap-3 rounded-md border border-hairline bg-surface p-3">
            <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-pill bg-sunken text-xs font-bold text-heading">
              {n(i + 1)}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Input aria-label={`${t('scr.report-review.topics.topicTitle')} ${n(i + 1)}`} value={k.title} readOnly={!canWrite} onChange={(e) => patch(k.id, { title: e.target.value })} dir="auto" className="font-semibold" placeholder={t('scr.report-review.topics.topicTitle')} />
              <Textarea aria-label={`${t('scr.report-review.topics.topicBody')} ${n(i + 1)}`} rows={2} value={k.body} readOnly={!canWrite} onChange={(e) => patch(k.id, { body: e.target.value })} dir="auto" placeholder={t('scr.report-review.topics.topicBody')} />
            </div>
            {canWrite && (
              <span className="flex flex-col">
                <IconButton size="sm" aria-label={t('scr.report-review.topics.up')} disabled={i === 0} onClick={() => move(i, -1)}>
                  <LIcon name="chevronUp" size={16} />
                </IconButton>
                <IconButton size="sm" aria-label={t('scr.report-review.topics.down')} disabled={i === topics.length - 1} onClick={() => move(i, 1)}>
                  <LIcon name="chevronDown" size={16} />
                </IconButton>
                <IconButton size="sm" aria-label={t('scr.report-review.topics.remove')} onClick={() => setTopics((l) => l.filter((x) => x.id !== k.id))}>
                  <LIcon name="trash" size={14} />
                </IconButton>
              </span>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}

/* ------------------------------------------------------------------ Golden 5 */
export function GoldenCard({ canWrite }: { canWrite: boolean }) {
  const { t, n } = useI18n();
  const reportFindings = useReportFindings();
  const [rows, setRows] = useState<GoldenRow[]>(() => initialGolden(reportFindings));
  const byId = new Map(FINDINGS.map((f) => [f.id, f]));
  const picked = goldenIds(rows);
  const patch = (id: string, p: Partial<GoldenRow>) => setRows((l) => l.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const move = (i: number, d: number) =>
    setRows((l) => {
      const j = i + d;
      if (j < 0 || j >= l.length) return l;
      const next = [...l];
      [next[i], next[j]] = [next[j] as GoldenRow, next[i] as GoldenRow];
      return next;
    });
  return (
    <Card headingLevel={2} title={t('scr.report-review.golden.title')} subtitle={t('scr.report-review.golden.subtitle')} bodyClassName="grid grid-cols-[minmax(0,1fr)_240px] gap-5">
      <ul className="flex flex-col gap-1.5" aria-label={t('scr.report-review.golden.title')}>
        {rows.map((r, i) => {
          const f = byId.get(r.id);
          if (!f) return null;
          const rank = picked.indexOf(r.id);
          return (
            <li key={r.id} data-in-golden={rank >= 0} className={`flex items-center gap-2 rounded-md border py-1.5 ps-2 pe-1 ${rank >= 0 ? 'border-hairline-strong bg-surface' : 'border-hairline bg-sunken'}`}>
              <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-pill text-xs font-bold ${rank >= 0 ? 'bg-heading text-surface' : 'bg-sunken text-muted'}`}>
                {rank >= 0 ? n(rank + 1) : '–'}
              </span>
              <span aria-hidden="true" className={`h-5 w-1 shrink-0 rounded-pill ${SEV_BAR[f.severity]}`} />
              <TitleText className={`flex-1 text-md ${r.excluded ? 'text-dimmed line-through' : 'text-ink'}`}>{f.title}</TitleText>
              <IdPill className="hidden text-xs @2xl:inline-block">{f.id}</IdPill>
              {canWrite && (
                <span className="flex items-center">
                  <IconButton size="sm" aria-label={`${r.pinned ? t('scr.report-review.golden.unpin') : t('scr.report-review.golden.pin')}: ${f.id}`} aria-pressed={r.pinned} onClick={() => patch(r.id, { pinned: !r.pinned })} className={r.pinned ? 'text-accent' : ''}>
                    <LIcon name="pin" size={15} />
                  </IconButton>
                  <IconButton size="sm" aria-label={`${t('scr.report-review.golden.up')}: ${f.id}`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <LIcon name="chevronUp" size={15} />
                  </IconButton>
                  <IconButton size="sm" aria-label={`${t('scr.report-review.golden.down')}: ${f.id}`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                    <LIcon name="chevronDown" size={15} />
                  </IconButton>
                  <IconButton size="sm" aria-label={`${r.excluded ? t('scr.report-review.golden.include') : t('scr.report-review.golden.exclude')}: ${f.id}`} aria-pressed={r.excluded} onClick={() => patch(r.id, { excluded: !r.excluded })}>
                    <LIcon name={r.excluded ? 'undo' : 'eyeOff'} size={15} />
                  </IconButton>
                </span>
              )}
            </li>
          );
        })}
      </ul>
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
    </Card>
  );
}

/* ------------------------------------------------------------------ report options */
export function OptionsCard({ canWrite }: { canWrite: boolean }) {
  const { t } = useI18n();
  const [sort, setSort] = useState(true);
  const [regression, setRegression] = useState(true);
  const [lang, setLang] = useState<'he' | 'en'>(REPORT.language);
  return (
    <Card headingLevel={2} title={t('scr.report-review.options.title')} bodyClassName="grid grid-cols-1 gap-5 @2xl:grid-cols-3">
      <Switch checked={sort} disabled={!canWrite} onCheckedChange={setSort} label={t('scr.report-review.options.sort')} description={t('scr.report-review.options.sortHint')} />
      <Switch checked={regression} disabled={!canWrite} onCheckedChange={setRegression} label={t('scr.report-review.options.regression')} description={t('scr.report-review.options.regressionHint')} />
      <div className="flex flex-col gap-1.5">
        <span className="text-[length:var(--fs-ui)] text-ink">{t('scr.report-review.options.language')}</span>
        <SegmentedControl size="sm" aria-label={t('scr.report-review.options.language')} value={lang} disabled={!canWrite} onValueChange={(v) => setLang(v as 'he' | 'en')} options={[{ value: 'he', label: t('scr.report-details.lang.he') }, { value: 'en', label: t('scr.report-details.lang.en') }]} />
        <span className="text-xs text-muted">{t('scr.report-review.options.languageHint')}</span>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ baseline / regression (G4) */
type TrendPhase = 'ready' | 'loading' | 'fail';

export function BaselineCard({ canWrite, baseline, onBaselineChange, forceTrend }: { canWrite: boolean; baseline: string; onBaselineChange: (v: string) => void; forceTrend?: TrendPhase | null }) {
  const { t, n } = useI18n();
  const versions = versionsOf(REPORT.productId);
  const baseVersion = versions.find((v) => v.version === baseline);
  const current = versions.find((v) => v.version === REPORT.version);
  const diff = baseline && baseline !== 'none' ? diffFor(REPORT.productId, baseline, REPORT.version) : undefined;
  const zombies = baseline && baseline !== 'none' ? zombiesFor() : [];
  const applies = baseline !== 'none' && trendApplies(baseline);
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
            options={[...baselineVersions().map((v) => ({ value: v, label: `v${v}`, description: versions.find((x) => x.version === v)?.date })), { value: 'none', label: t('scr.report-review.baseline.none') }]}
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
              <Banner tone="info">{t('scr.report-review.baseline.trendMajor', { baseline: `v${baseline}`, current: `v${REPORT.version}` })}</Banner>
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

