import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useDataMode } from '../../../api/dataMode';
import { fetchHealth } from '../../../api/endpoints';
import { useApiQuery } from '../../../api/queryClient';
import { qk } from '../../../api/queryKeys';
import { useWizStatus } from '../../../data/wiz';
import { toast } from '../../../kit/overlays';
import { useTicker } from './shared/useTicker';

/**
 * `not-configured` = the server has no WIZI_CLIENT_ID / WIZI_CLIENT_SECRET (status `enabled: false` without an error, or `/api/health.wizi_enabled` false; the other
 * routes answer 501): the likeliest first-run state. `checking` = the first status answer is still on its way (live only).
 */
export type WizStatusKind = 'connected' | 'unreachable' | 'rate-limited' | 'not-configured' | 'checking';
const MOCK_KINDS: readonly WizStatusKind[] = ['connected', 'unreachable', 'rate-limited', 'not-configured'];
/** Mock countdown of `?wiz=rate-limited` (design hook). */
export const RETRY_AFTER_SECONDS = 30;
/** Live: the app limiter sends NO Retry-After (plan A9), so a 429 waits one full limiter window (60 s) and then re-checks by itself. */
export const LIVE_RATE_LIMIT_SECONDS = 60;

export interface WizConnection {
  status: WizStatusKind;
  /** Seconds until a rate-limited connection may be used again (0 otherwise). */
  retryAfter: number;
  /** A connectivity check is in flight. */
  checking: boolean;
  retry: () => void;
}

/** MOCK mode: the initial state comes from `?wiz=connected|unreachable|rate-limited|not-configured` (design and test hook). */
function useMockConnection(messages: { restored: string }, enabled: boolean): WizConnection {
  const [search] = useSearchParams();
  const raw = enabled ? search.get('wiz') : null;
  const initial: WizStatusKind = MOCK_KINDS.find((k) => k === raw) ?? 'connected';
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

  useTicker(enabled && status === 'rate-limited', 1000, () => {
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

/**
 * LIVE mode: `GET /api/wizi/status` (a live Wiz call, fetched once; "retry" refetches it) plus `GET /api/health` for `wizi_enabled` when the status call itself failed
 * (credentials absent -> not configured, otherwise unreachable). A 429 shows a FIXED 60 s countdown and re-checks automatically when it ends.
 */
function useLiveConnection(messages: { restored: string }, enabled: boolean): WizConnection {
  const status = useWizStatus();
  const failed = enabled && status.status === 'error';
  const health = useApiQuery({ queryKey: qk.health, queryFn: ({ signal }) => fetchHealth(signal), enabled: failed });
  const limited = failed && status.error?.kind === 'rateLimit';
  // A 429 answer is on screen and no recheck is in flight: the countdown runs.
  const armed = limited && !status.isFetching;
  const [retryAfter, setRetryAfter] = useState(0);
  const [wasArmed, setWasArmed] = useState(false);
  if (armed !== wasArmed) {
    setWasArmed(armed);
    setRetryAfter(armed ? LIVE_RATE_LIMIT_SECONDS : 0);
  }
  const { refetch } = status;
  useTicker(armed, 1000, () => {
    if (retryAfter <= 1) {
      setRetryAfter(0);
      refetch();
    } else setRetryAfter(retryAfter - 1);
  });

  let kind: WizStatusKind;
  if (!enabled) kind = 'connected';
  else if (limited) kind = 'rate-limited';
  else if (failed) kind = health.data?.wizi_enabled === false ? 'not-configured' : 'unreachable';
  else if (status.status === 'loading' || status.data === undefined) kind = 'checking';
  else kind = status.data.kind;

  // A recovery is announced once (no toast on the first answer).
  const previous = useRef<WizStatusKind>(kind);
  useEffect(() => {
    if ((previous.current === 'unreachable' || previous.current === 'rate-limited') && kind === 'connected') toast.success(messages.restored);
    previous.current = kind;
  }, [kind, messages.restored]);

  const retry = useCallback(() => {
    if (kind === 'unreachable') refetch();
  }, [kind, refetch]);

  return { status: kind, retryAfter: kind === 'rate-limited' ? retryAfter : 0, checking: enabled && (kind === 'checking' || (kind === 'unreachable' && status.isFetching)), retry };
}

/** Connection state of the Wiz API: live = the server's answer, mock = `?wiz=` (see the two hooks above). */
export function useWizConnection(messages: { restored: string }): WizConnection {
  const live = useDataMode() === 'live';
  const mock = useMockConnection(messages, !live);
  const real = useLiveConnection(messages, live);
  return live ? real : mock;
}
