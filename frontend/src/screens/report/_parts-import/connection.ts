import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from '../../../kit/overlays';
import { useTicker } from './shared/useTicker';

/** `not-configured` = the server has no WIZI_CLIENT_ID / WIZI_CLIENT_SECRET (status `enabled: false`, the other routes answer 501): the likeliest first-run state. */
export type WizStatusKind = 'connected' | 'unreachable' | 'rate-limited' | 'not-configured';
const KINDS: readonly WizStatusKind[] = ['connected', 'unreachable', 'rate-limited', 'not-configured'];
export const RETRY_AFTER_SECONDS = 30;

export interface WizConnection {
  status: WizStatusKind;
  /** Seconds until a rate-limited connection may be used again (0 otherwise). */
  retryAfter: number;
  /** A connectivity check is in flight. */
  checking: boolean;
  retry: () => void;
}

/**
 * Connection state of the Wiz API. The initial state comes from `?wiz=connected|unreachable|rate-limited|not-configured` (design and
 * test hook); a rate limit counts its Retry-After down on its own, and "retry" on an unreachable API re-checks it.
 */
export function useWizConnection(messages: { restored: string }): WizConnection {
  const [search] = useSearchParams();
  const raw = search.get('wiz');
  const initial: WizStatusKind = KINDS.find((k) => k === raw) ?? 'connected';
  const [status, setStatus] = useState<WizStatusKind>(initial);
  const [retryAfter, setRetryAfter] = useState(initial === 'rate-limited' ? RETRY_AFTER_SECONDS : 0);
  const [checking, setChecking] = useState(false);

  // The URL param can change while mounted (design hook): re-seed during render instead of in an effect.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setStatus(initial);
    setRetryAfter(initial === 'rate-limited' ? RETRY_AFTER_SECONDS : 0);
  }

  useTicker(status === 'rate-limited', 1000, () => {
    if (retryAfter <= 1) {
      setRetryAfter(0);
      setStatus('connected');
      toast.success(messages.restored);
    } else setRetryAfter(retryAfter - 1);
  });

  useEffect(() => {
    if (!checking) return undefined;
    const id = window.setTimeout(() => {
      setChecking(false);
      setStatus('connected');
      toast.success(messages.restored);
    }, 900);
    return () => window.clearTimeout(id);
  }, [checking, messages.restored]);

  const retry = useCallback(() => {
    if (status === 'unreachable') setChecking(true);
  }, [status]);

  return { status, retryAfter, checking, retry };
}
