import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SUGGEST_FIELD_EXCEPTION_REASON } from '../../../api/endpoints';
import { aiErrorMessageKey } from '../../../data/ai';
import { aiBudget } from '../../../data/aiEnrich';
import { SUGGEST_MAX_CHARS, useReportPorts } from '../../../data/report/ports';
import { useI18n } from '../../../i18n';
import { Button } from '../../../kit/forms';
import { LoadingSpinner } from '../../../kit/data';
import { toast } from '../../../kit/overlays';
import { useAiSettings } from '../../../lib/aiSettings';
import { LIcon } from './icons';

export interface AiImprove {
  /** The trigger (put it in the Textarea `actions` slot). */
  button: ReactNode;
  /** Suggestion / progress panel (render under the field). `null` while idle. */
  panel: ReactNode;
}

/**
 * "Improve wording with AI" for one field: idle -> working -> suggestion with Accept / Discard. `POST /api/suggest {text, field, model}`
 * through the AI port (mock mode answers from the deterministic mock port, no network). The caller applies the accepted text; discarding
 * leaves the field untouched. `field` is the prompt hint (the form passes the field label; `kind: 'reason'` sends `exception_reason`).
 * Gating is real (parity gap A5): when the server has no AI (`useAiSettings().aiEnabled` false, `/api/health` ai_enabled) the button is
 * disabled with a hint, and a call that still reaches the (501) endpoint gets the "not configured" copy. Failures show ONE toast
 * (429 / 502 / 400 wording, `aiErrorMessageKey`); leaving the field aborts the request in flight.
 */
export function useAiImprove(value: string, onAccept: (text: string) => void, { kind = 'text', disabled = false, field }: { kind?: 'text' | 'reason'; disabled?: boolean; field?: string } = {}): AiImprove {
  const { t } = useI18n();
  const { ai } = useReportPorts();
  const aiEnabled = useAiSettings((st) => st.aiEnabled);
  const [phase, setPhase] = useState<'idle' | 'working' | 'ready'>('idle');
  const [suggestion, setSuggestion] = useState('');
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);

  const run = async () => {
    const { aiEnabled: on, model } = useAiSettings.getState();
    if (!on) {
      toast.error(t('scr.report.ai.err501'));
      return;
    }
    const text = value.trim();
    if (!text || phase === 'working') return;
    if (text.length > SUGGEST_MAX_CHARS) {
      toast.error(t('scr.report.ai.live.err.tooLong', { max: String(SUGGEST_MAX_CHARS) }));
      return;
    }
    ctl.current?.abort();
    const mine = new AbortController();
    ctl.current = mine;
    setPhase('working');
    aiBudget.record();
    try {
      const improved = (await ai.improve({ text, field: kind === 'reason' ? SUGGEST_FIELD_EXCEPTION_REASON : (field ?? 'text'), ...(model ? { model } : {}) }, mine.signal)).trim();
      if (mine.signal.aborted) return;
      if (!improved) {
        setPhase('idle');
        toast.error(t('scr.report.ai.live.err.upstream'));
        return;
      }
      setSuggestion(improved);
      setPhase('ready');
    } catch (e) {
      if (mine.signal.aborted) return;
      setPhase('idle');
      const key = aiErrorMessageKey(e);
      if (key) toast.error(t(key));
    } finally {
      if (ctl.current === mine) ctl.current = null;
    }
  };

  const button = (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => void run()}
      disabled={disabled || !aiEnabled || !value.trim() || phase === 'working'}
      loading={phase === 'working'}
      iconStart={phase === 'working' ? undefined : <LIcon name="sparkle" size={14} />}
      className="-ms-2 text-accent"
      {...(!aiEnabled ? { title: t('scr.report.ai.off') } : {})}
    >
      {phase === 'working' ? t('scr.report.ai.working') : aiEnabled ? t('scr.report.ai.improve') : t('scr.report.ai.unavailable')}
    </Button>
  );

  const panel =
    phase === 'idle' ? null : phase === 'working' ? (
      <div role="status" className="flex items-center gap-2 rounded-md border border-hairline bg-sunken px-3 py-2 text-sm text-muted">
        <LoadingSpinner size={16} label={t('scr.report.ai.working')} />
        {t('scr.report.ai.working')}
      </div>
    ) : (
      <div role="group" aria-label={t('scr.report.ai.suggestion')} className="flex flex-col gap-2 rounded-md border border-accent bg-accent-tint px-3 py-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-heading">
          <LIcon name="sparkle" size={14} className="text-accent" />
          {t('scr.report.ai.suggestion')}
        </p>
        <p dir="auto" className="text-md leading-[var(--lh-read)] text-ink">
          {suggestion}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              onAccept(suggestion);
              setPhase('idle');
            }}
          >
            {t('scr.report.ai.accept')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setPhase('idle')}>
            {t('scr.report.ai.discard')}
          </Button>
          <span className="text-xs text-muted">{t('scr.report.ai.note')}</span>
        </div>
      </div>
    );

  return { button, panel };
}
