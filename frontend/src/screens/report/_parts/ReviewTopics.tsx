import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n';
import { useAiSettings } from '../../../lib/aiSettings';
import { Card } from '../../../kit/data';
import { Textarea } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { REPORT } from '../../../mocks';
import { AI_TOPIC_SUGGESTIONS } from '../../../mocks/ext-report-core';
import { LIcon } from './icons';
import { liveReportDoc } from '../../../data/report/instances';
import { useReportStore } from '../../_lib';
import { useLiveDoc, useReportFacts } from '../../_lib/useReportFacts';
import { linesToTopics, topicsToLines } from './reviewModel';
import { READING } from './DetailTabs';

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
