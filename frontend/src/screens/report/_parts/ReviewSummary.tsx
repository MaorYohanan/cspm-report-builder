import { useEffect, useMemo, useRef, useState } from 'react';
import { isAiRetryable } from '../../../api/serverErrors';
import { useAiCapabilities, useExecSummary } from '../../../data/ai';
import { useI18n, type MessageKey } from '../../../i18n';
import { Banner, Card, ProgressBar } from '../../../kit/data';
import { Button, Checkbox, Textarea } from '../../../kit/forms';
import { REPORT } from '../../../mocks';
import { AI_SUMMARY_VARIANTS } from '../../../mocks/ext-report-core';
import { LIcon } from './icons';
import { liveReportDoc } from '../../../data/report/instances';
import { useReportFindings, useReportStore } from '../../_lib';
import { useLiveDoc, useReportFacts } from '../../_lib/useReportFacts';
import { READING } from './DetailTabs';
import { AI_MAX_FINDINGS, aiCountBlock, execSummaryPayload, useAiSourceFindings, useTimers } from './reviewShared';

/* ------------------------------------------------------------------ executive summary */
type AiPhase = 'idle' | 'working' | 'ready';
const STEPS = ['scr.report-review.summary.step1', 'scr.report-review.summary.step2', 'scr.report-review.summary.step3'] as const;
const EMPTY_ANSWER: MessageKey = 'scr.report.ai.live.err.upstream';

export function SummaryCard({ canWrite, approved, onApprovedChange }: { canWrite: boolean; approved: boolean; onApprovedChange: (v: boolean) => void }) {
  const { t, n } = useI18n();
  const { aiEnabled, model } = useAiCapabilities();
  // Legacy guard (export.js 1171-1238): nothing to summarise without findings, and AI needs the server to have it (501 otherwise).
  const findingCount = useReportFindings().length;
  // MOCK: the text is local state mirrored into the flow store (the report card reads "summary present" from there).
  // LIVE: the text IS `meta.execSummary` of the working report; every other reader (readiness, the PDF) reads that one value.
  const live = useReportFacts().live;
  const docText = useLiveDoc((st) => st.meta.execSummary);
  const client = useLiveDoc((st) => st.meta.client);
  const [localText, setLocalText] = useState(() => useReportStore.getState().summaryText ?? REPORT.execSummary);
  const setSummary = useReportStore((st) => st.setSummary);
  useEffect(() => {
    if (!live) setSummary(localText);
  }, [live, localText, setSummary]);
  // LIVE: what would be sent (acknowledged findings are not in the report, so they are not summarised) and whether it may be sent at all.
  const source = useAiSourceFindings();
  const payload = useMemo(() => execSummaryPayload(source), [source]);
  const countBlock = live ? aiCountBlock(payload.length) : findingCount === 0 ? 'none' : null;
  const aiBlocked = !aiEnabled ? t('scr.report.ai.off') : countBlock === 'none' ? t('scr.report-review.summary.noFindings') : countBlock === 'tooMany' ? t('scr.report-live-p7.review.ai.tooMany', { max: n(AI_MAX_FINDINGS), count: n(payload.length) }) : null;
  const text = live ? docText : localText;
  const setText = (value: string) => (live ? liveReportDoc.getState().setMeta({ execSummary: value }) : setLocalText(value));
  const [phase, setPhase] = useState<AiPhase>('idle');
  const [step, setStep] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [proposal, setProposal] = useState('');
  const { later, clear } = useTimers();
  // LIVE generation: the typed hook (aborts on unmount, refuses 0 / over 500 findings, maps 501 / 429 / 502 / 400). The answer is a PROPOSAL only.
  const ai = useExecSummary();
  const inFlight = useRef(false);

  const generateMock = () => {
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
  const generateLive = async () => {
    if (inFlight.current || aiBlocked !== null) return; // a double click sends ONE request
    inFlight.current = true;
    setAttempt((a) => a + 1);
    try {
      const clientName = client.trim();
      await ai.run({ findings: payload, ...(clientName ? { client: clientName } : {}) });
    } finally {
      inFlight.current = false;
    }
  };
  const generate = live ? () => void generateLive() : generateMock;
  const edit = (value: string) => {
    setText(value);
    if (approved) onApprovedChange(false);
  };

  const working = live ? ai.status === 'working' : phase === 'working';
  const proposalText = live ? (ai.text ?? '') : proposal;
  const ready = live ? ai.status === 'done' && proposalText !== '' : phase === 'ready';
  const errorKey: MessageKey | null = live ? (ai.status === 'error' ? ai.messageKey : ai.status === 'done' && proposalText === '' ? EMPTY_ANSWER : null) : null;
  const retryable = live && (ai.status === 'done' || (ai.issue !== null && (isAiRetryable(ai.issue) || ai.issue === 'unknown')));
  const dismiss = () => (live ? ai.reset() : setPhase('idle'));

  return (
    <Card headingLevel={2}
      title={t('scr.report-review.summary.title')}
      subtitle={t('scr.report-review.summary.subtitle')}
      actions={
        canWrite ? (
          <Button variant="secondary" size="sm" iconStart={<LIcon name="sparkle" size={14} />} onClick={generate} loading={working} disabled={aiBlocked !== null} {...(aiBlocked ? { title: aiBlocked } : {})}>
            {phase === 'idle' && attempt === 0 ? t('scr.report-review.summary.generate') : t('scr.report-review.summary.regenerate')}
          </Button>
        ) : undefined
      }
      bodyClassName="flex flex-col gap-4"
    >
      {working && !live && (
        <div role="status" className="flex flex-col gap-2 rounded-md border border-hairline bg-sunken px-4 py-3" data-testid="summary-progress">
          <p className="text-sm font-medium text-heading">{t(STEPS[step] ?? STEPS[0])}</p>
          <ProgressBar value={(step + 1) * 33} label={t('scr.report-review.summary.generate')} />
        </div>
      )}
      {working && live && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline bg-sunken px-4 py-3" data-testid="summary-progress">
          <p className="text-sm font-medium text-heading">{t('scr.report-live-p7.review.summary.working', { count: n(payload.length) })}</p>
          <Button size="sm" variant="ghost" onClick={ai.cancel}>
            {t('scr.report-live-p7.review.ai.cancel')}
          </Button>
        </div>
      )}
      {errorKey && (
        <div data-testid="summary-error">
          <Banner
            tone="danger"
            onDismiss={ai.reset}
            action={
              retryable ? (
                <Button size="sm" variant="secondary" onClick={generate}>
                  {t('scr.report-live-p7.review.ai.retry')}
                </Button>
              ) : undefined
            }
          >
            {t(errorKey)}
          </Banner>
        </div>
      )}
      {ready && (
        <div role="group" aria-label={t('scr.report-review.summary.proposal')} className="flex flex-col gap-3 rounded-md border border-accent bg-accent-tint px-4 py-3" data-testid="summary-proposal">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-heading">
            <LIcon name="sparkle" size={14} className="text-accent" />
            {t('scr.report-review.summary.proposal')}
          </p>
          <p dir="auto" className={`${READING} whitespace-pre-line`}>
            {proposalText}
          </p>
          {live && text.trim() !== '' && <p className="text-xs text-muted">{t('scr.report-live-p7.review.summary.replaceNote')}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                edit(proposalText);
                dismiss();
              }}
            >
              {t('scr.report-review.summary.accept')}
            </Button>
            <Button size="sm" variant="secondary" onClick={generate}>
              {t('scr.report-review.summary.regenerate')}
            </Button>
            <Button size="sm" variant="ghost" onClick={dismiss}>
              {t('scr.report.ai.discard')}
            </Button>
          </div>
        </div>
      )}
      {live && ready && (
        <span className="sr-only" role="status">
          {t('scr.report-live-p7.review.ai.ready')}
        </span>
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
        <div className="flex min-w-0 flex-col gap-1">
          <p className="flex items-center gap-1.5 text-sm text-muted">
            <LIcon name="sparkle" size={14} />
            {aiBlocked ?? t('scr.report-review.summary.model', { model })}
          </p>
          {live && canWrite && aiEnabled && <p className="text-xs text-muted">{t('scr.report-live-p7.review.summary.privacy')}</p>}
          {live && !canWrite && <p className="text-xs text-muted">{t('scr.report-live-p7.review.ai.viewerNote')}</p>}
        </div>
        <Checkbox checked={approved} disabled={!canWrite} onCheckedChange={onApprovedChange} label={t('scr.report-review.summary.approve')} />
      </div>
      <span className="sr-only" aria-live="polite">
        {t('scr.report-review.summary.words', { count: n(text.trim() ? text.trim().split(/\s+/).length : 0) })}
      </span>
    </Card>
  );
}
