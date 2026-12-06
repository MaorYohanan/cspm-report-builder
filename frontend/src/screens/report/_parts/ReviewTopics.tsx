import { useEffect, useMemo, useRef, useState } from 'react';
import { isAiRetryable } from '../../../api/serverErrors';
import { useAiCapabilities, useKeyTopics } from '../../../data/ai';
import { useI18n, type MessageKey } from '../../../i18n';
import { Banner, Card } from '../../../kit/data';
import { Button, Textarea } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { REPORT } from '../../../mocks';
import { AI_TOPIC_SUGGESTIONS } from '../../../mocks/ext-report-core';
import { LIcon } from './icons';
import { liveReportDoc } from '../../../data/report/instances';
import { useReportStore } from '../../_lib';
import { useLiveDoc, useReportFacts } from '../../_lib/useReportFacts';
import { linesToTopics, topicsToLines } from './reviewModel';
import { READING } from './DetailTabs';
import { AI_MAX_FINDINGS, aiCountBlock, keyTopicsPayload, mergeTopicLines, topicLines, useAiSourceFindings } from './reviewShared';

const EMPTY_ANSWER: MessageKey = 'scr.report.ai.live.err.upstream';

/* ------------------------------------------------------------------ key topics */
/**
 * Key topics are LINES (legacy textarea; the report builder prints one topic per line, decision 4 / parity gap C11): the
 * UI edits exactly that, one topic per line, so what you type is what the PDF shows.
 *
 * LIVE AI: one button (editors, AI on, 1 to 500 findings) sends the titles and severities and shows the answer as a PROPOSAL
 * (Replace / Add / Dismiss); the text is never touched before the user accepts. MOCK keeps the fixture suggestion chips.
 */
export function TopicsCard({ canWrite }: { canWrite: boolean }) {
  const { t, n } = useI18n();
  const { aiEnabled } = useAiCapabilities();
  // MOCK: local lines mirrored into the flow store. LIVE: the lines ARE `meta.keyTopics` (one topic per line, the legacy text).
  const live = useReportFacts().live;
  const docText = useLiveDoc((st) => st.meta.keyTopics);
  const client = useLiveDoc((st) => st.meta.client);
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

  // LIVE generation (see the summary card: same rules).
  const source = useAiSourceFindings();
  const payload = useMemo(() => keyTopicsPayload(source), [source]);
  const countBlock = aiCountBlock(payload.length);
  const blocked = !aiEnabled ? t('scr.report.ai.off') : countBlock === 'none' ? t('scr.report-live-p7.review.topics.noFindings') : countBlock === 'tooMany' ? t('scr.report-live-p7.review.ai.tooMany', { max: n(AI_MAX_FINDINGS), count: n(payload.length) }) : null;
  const ai = useKeyTopics();
  const inFlight = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const generate = async () => {
    if (inFlight.current || blocked !== null) return;
    inFlight.current = true;
    setAttempt((a) => a + 1);
    try {
      const clientName = client.trim();
      await ai.run({ findings: payload, ...(clientName ? { client: clientName } : {}) });
    } finally {
      inFlight.current = false;
    }
  };
  const working = ai.status === 'working';
  const proposed = ai.status === 'done' ? topicLines(ai.text ?? '') : [];
  const ready = proposed.length > 0;
  const errorKey: MessageKey | null = ai.status === 'error' ? ai.messageKey : ai.status === 'done' && !ready ? EMPTY_ANSWER : null;
  const retryable = ai.status === 'done' || (ai.issue !== null && (isAiRetryable(ai.issue) || ai.issue === 'unknown'));
  const hasText = text.trim() !== '';

  return (
    <Card
      headingLevel={2}
      title={t('scr.report-review.topics.title')}
      subtitle={t('scr.report-review.topics.subtitle', { count: n(topics.length) })}
      actions={
        live && canWrite ? (
          <Button variant="secondary" size="sm" iconStart={<LIcon name="sparkle" size={14} />} onClick={() => void generate()} loading={working} disabled={blocked !== null} {...(blocked ? { title: blocked } : {})}>
            {attempt === 0 ? t('scr.report-live-p7.review.topics.generate') : t('scr.report-live-p7.review.topics.regenerate')}
          </Button>
        ) : undefined
      }
      bodyClassName="flex flex-col gap-4"
    >
      {!live && canWrite && suggestions.length > 0 && aiEnabled && (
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
      {live && working && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline bg-sunken px-4 py-3" data-testid="topics-progress">
          <p className="text-sm font-medium text-heading">{t('scr.report-live-p7.review.topics.working', { count: n(payload.length) })}</p>
          <Button size="sm" variant="ghost" onClick={ai.cancel}>
            {t('scr.report-live-p7.review.ai.cancel')}
          </Button>
        </div>
      )}
      {live && errorKey && (
        <div data-testid="topics-error">
          <Banner
            tone="danger"
            onDismiss={ai.reset}
            action={
              retryable ? (
                <Button size="sm" variant="secondary" onClick={() => void generate()}>
                  {t('scr.report-live-p7.review.ai.retry')}
                </Button>
              ) : undefined
            }
          >
            {t(errorKey)}
          </Banner>
        </div>
      )}
      {live && ready && (
        <div role="group" aria-label={t('scr.report-live-p7.review.topics.proposal')} className="flex flex-col gap-3 rounded-md border border-accent bg-accent-tint px-4 py-3" data-testid="topics-proposal">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-heading">
            <LIcon name="sparkle" size={14} className="text-accent" />
            {t('scr.report-live-p7.review.topics.proposal')}
          </p>
          <ul dir="auto" className={`${READING} list-disc ps-5`}>
            {proposed.map((line, i) => (
              <li key={`${i}-${line}`}>{line}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {hasText ? (
              <>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setText(proposed.join('\n'));
                    ai.reset();
                  }}
                >
                  {t('scr.report-live-p7.review.topics.replace')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setText((cur) => mergeTopicLines(cur, proposed));
                    ai.reset();
                  }}
                >
                  {t('scr.report-live-p7.review.topics.add')}
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setText(proposed.join('\n'));
                  ai.reset();
                }}
              >
                {t('scr.report-live-p7.review.topics.use')}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={ai.reset}>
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
      {canWrite && !aiEnabled && <p className="text-xs text-muted">{t('scr.report.ai.off')}</p>}
      {live && canWrite && aiEnabled && blocked !== null && <p className="text-xs text-muted">{blocked}</p>}
      <Textarea aria-label={t('scr.report-review.topics.title')} rows={6} value={text} readOnly={!canWrite} onChange={(e) => setText(e.target.value)} dir="auto" placeholder={t('scr.report-review.topics.placeholder')} className={READING} />
      <p className="text-xs text-muted">{t('scr.report-review.topics.linesHint')}</p>
      {live && canWrite && aiEnabled && <p className="text-xs text-muted">{t('scr.report-live-p7.review.topics.privacy')}</p>}
      {live && !canWrite && <p className="text-xs text-muted">{t('scr.report-live-p7.review.ai.viewerNote')}</p>}
    </Card>
  );
}
