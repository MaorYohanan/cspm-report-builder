import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { Button } from '../../../kit/forms';
import { LoadingSpinner } from '../../../kit/data';
import { toast } from '../../../kit/overlays';
import { useAiSettings } from '../../../lib/aiSettings';
import { mockImprove } from '../../../mocks/ext-report-core';
import { LIcon } from './icons';

export interface AiImprove {
  /** The trigger (put it in the Textarea `actions` slot). */
  button: ReactNode;
  /** Suggestion / progress panel (render under the field). `null` while idle. */
  panel: ReactNode;
}

/**
 * "Improve wording with AI" for one field: idle -> working -> suggestion with Accept / Discard. Deterministic mock (no network).
 * The caller applies the accepted text; discarding leaves the field untouched.
 * Gating is real (parity gap A5): when the server has no AI (`useAiSettings().aiEnabled` false, `/api/health` ai_enabled)
 * the button is disabled with a hint, and a call that still reaches the (501) endpoint gets the "not configured" copy.
 */
export function useAiImprove(value: string, onAccept: (text: string) => void, { kind = 'text', disabled = false }: { kind?: 'text' | 'reason'; disabled?: boolean } = {}): AiImprove {
  const { t } = useI18n();
  const aiEnabled = useAiSettings((st) => st.aiEnabled);
  const [phase, setPhase] = useState<'idle' | 'working' | 'ready'>('idle');
  const [suggestion, setSuggestion] = useState('');
  const timer = useRef<number | undefined>(undefined);
  const cancel = useCallback(() => window.clearTimeout(timer.current), []);
  useEffect(() => cancel, [cancel]);

  const run = () => {
    if (!useAiSettings.getState().aiEnabled) {
      toast.error(t('scr.report.ai.err501'));
      return;
    }
    setPhase('working');
    cancel();
    timer.current = window.setTimeout(() => {
      setSuggestion(mockImprove(value, kind));
      setPhase('ready');
    }, 900);
  };

  const button = (
    <Button
      size="sm"
      variant="ghost"
      onClick={run}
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
