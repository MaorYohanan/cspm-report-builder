import { useEffect, useState } from 'react';
import { useAiSettings } from '../../../lib/aiSettings';
import { useI18n } from '../../../i18n';
import { Card, ProgressBar } from '../../../kit/data';
import { Button, Checkbox, Textarea } from '../../../kit/forms';
import { REPORT } from '../../../mocks';
import { AI_SUMMARY_VARIANTS } from '../../../mocks/ext-report-core';
import { LIcon } from './icons';
import { liveReportDoc } from '../../../data/report/instances';
import { useReportFindings, useReportStore } from '../../_lib';
import { useLiveDoc, useReportFacts } from '../../_lib/useReportFacts';
import { READING } from './DetailTabs';
import { useTimers } from './reviewShared';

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
