import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { adaptHealth } from '../api/adapters';
import { useDataMode } from '../api/dataMode';
import { fetchHealth } from '../api/endpoints';
import { qk } from '../api/queryKeys';
import { useApiQuery } from '../api/queryClient';
import { aiIssue, type AiIssue } from '../api/serverErrors';
import type { ExecSummaryFindingInput } from '../api/types';
import type { MessageKey } from '../i18n';
import { useAiSettings } from '../lib/aiSettings';
import { useReportPorts } from './report/ports';

/* ------------------------------------------------------------------ capabilities */
export type AiCapabilityStatus = 'loading' | 'on' | 'off' | 'unknown';

export interface AiCapabilities {
  /** The ONE flag every AI control reads (also through `useAiSettings`): off = disabled with a hint, never hidden silently. */
  aiEnabled: boolean;
  /** The models the server offers (the constants in mock mode). */
  models: readonly string[];
  /** The model every AI call sends (the one picked in the AI menu). */
  model: string;
  /**
   * `loading`: live and `/api/health` has not answered yet; `unknown`: live and it failed (the last known flag is kept; a 501 is still
   * mapped to the "not configured" copy); `on` / `off`: what the server (live) or the `?ai=off` flag (mock) says.
   */
  status: AiCapabilityStatus;
}

/**
 * AI capabilities of the app (parity A5). LIVE: `GET /api/health` (`ai_enabled`, `ai_models`, `ai_default_model`) synced into
 * `useAiSettings`, so every control that reads the store (form improvers, detail action, bulk bar, list menu, exception-reason improver,
 * version-diff narrative, Review) follows the server. MOCK: nothing is fetched; the store keeps the URL flag (`?ai=off`).
 * Call it once where an AI control lives (the workspace and the shell do): the query is shared, so it is one request.
 */
export function useAiCapabilities(): AiCapabilities {
  const live = useDataMode() === 'live';
  const aiEnabled = useAiSettings((s) => s.aiEnabled);
  const models = useAiSettings((s) => s.models);
  const model = useAiSettings((s) => s.model);
  const health = useApiQuery({ queryKey: qk.health, queryFn: ({ signal }) => fetchHealth(signal), enabled: live });
  const data = health.data;
  useEffect(() => {
    if (!live || !data) return;
    const caps = adaptHealth(data);
    useAiSettings.getState().setCapabilities({ aiEnabled: caps.aiEnabled, models: caps.aiModels, defaultModel: caps.aiDefaultModel });
  }, [live, data]);
  // Before the first answer the store still holds the default (on); the status says so, controls stay usable (a 501 is handled).
  const status: AiCapabilityStatus = !live ? (aiEnabled ? 'on' : 'off') : data ? (data.ai_enabled ? 'on' : 'off') : health.isError ? 'unknown' : 'loading';
  // Right after the answer arrived the effect has not run yet: report the server's flag, not the stale store value.
  return { aiEnabled: live && data ? data.ai_enabled : aiEnabled, models, model, status };
}

/* ------------------------------------------------------------------ error mapping */
const ISSUE_KEYS: Readonly<Record<Exclude<AiIssue, 'aborted'>, MessageKey>> = {
  notConfigured: 'scr.api.err.notConfigured',
  rateLimit: 'scr.report.ai.live.err.rateLimit',
  upstream: 'scr.report.ai.live.err.upstream',
  invalid: 'scr.report.ai.live.err.invalid',
  forbidden: 'scr.api.err.forbidden',
  notFound: 'scr.api.err.notFound',
  network: 'scr.api.err.network',
  unknown: 'scr.api.err.unknown',
};

/**
 * i18n key of an AI failure, `null` for a cancellation (no message). 501 -> the "not configured" copy of `errorMessages`; 429 / 502 / 400
 * get AI-specific wording (the 502 also covers "all models are rate limited", which is NOT a 429); the rest reuses the generic copy.
 */
export const aiIssueMessageKey = (issue: AiIssue): MessageKey | null => (issue === 'aborted' ? null : ISSUE_KEYS[issue]);
export const aiErrorMessageKey = (e: unknown): MessageKey | null => aiIssueMessageKey(aiIssue(e));

/* ------------------------------------------------------------------ typed one-shot requests (exec summary, key topics) */
export type AiRequestStatus = 'idle' | 'working' | 'done' | 'error';

export interface AiRequest<I> {
  status: AiRequestStatus;
  /** The generated text (`done`). */
  text: string | null;
  issue: AiIssue | null;
  /** i18n key of the failure (`error`), `null` otherwise. */
  messageKey: MessageKey | null;
  /** Sends the request; resolves with the text, or null on failure / cancel / AI off (the state says which). A second call cancels the first. */
  run: (input: I) => Promise<string | null>;
  cancel: () => void;
  reset: () => void;
}

function useAiRequest<I>(send: (input: I, model: string | undefined, signal: AbortSignal) => Promise<string>, precheck: (input: I) => AiIssue | null): AiRequest<I> {
  const [state, setState] = useState<{ status: AiRequestStatus; text: string | null; issue: AiIssue | null; key: MessageKey | null }>({ status: 'idle', text: null, issue: null, key: null });
  const ctl = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const sendRef = useRef(send);
  const precheckRef = useRef(precheck);
  useEffect(() => {
    sendRef.current = send;
    precheckRef.current = precheck;
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      ctl.current?.abort();
    };
  }, []);

  const cancel = useCallback(() => {
    ctl.current?.abort();
    ctl.current = null;
    setState((s) => (s.status === 'working' ? { status: 'idle', text: null, issue: null, key: null } : s));
  }, []);
  const reset = useCallback(() => {
    ctl.current?.abort();
    ctl.current = null;
    setState({ status: 'idle', text: null, issue: null, key: null });
  }, []);
  const run = useCallback(async (input: I): Promise<string | null> => {
    ctl.current?.abort();
    if (!useAiSettings.getState().aiEnabled) {
      setState({ status: 'error', text: null, issue: 'notConfigured', key: ISSUE_KEYS.notConfigured });
      return null;
    }
    const bad = precheckRef.current(input);
    if (bad) {
      setState({ status: 'error', text: null, issue: bad, key: aiIssueMessageKey(bad) });
      return null;
    }
    const mine = new AbortController();
    ctl.current = mine;
    setState({ status: 'working', text: null, issue: null, key: null });
    const model = useAiSettings.getState().model;
    try {
      const text = (await sendRef.current(input, model, mine.signal)).trim();
      if (mine.signal.aborted || !alive.current) return null;
      setState({ status: 'done', text, issue: null, key: null });
      return text;
    } catch (e) {
      if (mine.signal.aborted || !alive.current) return null;
      const key = aiErrorMessageKey(e);
      if (key === null) {
        setState({ status: 'idle', text: null, issue: null, key: null });
        return null;
      }
      setState({ status: 'error', text: null, issue: aiIssue(e), key });
      return null;
    } finally {
      if (ctl.current === mine) ctl.current = null;
    }
  }, []);

  return useMemo(() => ({ status: state.status, text: state.text, issue: state.issue, messageKey: state.key, run, cancel, reset }), [state, run, cancel, reset]);
}

/** The server accepts at most 500 findings per call (400 otherwise): the hook refuses first, without a request. */
export const EXEC_SUMMARY_MAX_FINDINGS = 500;

export interface ExecSummaryInput {
  findings: ExecSummaryFindingInput[];
  client?: string;
}
export interface KeyTopicsInput {
  findings: Array<{ title: string; severity: string }>;
  client?: string;
}

/**
 * Executive summary of the findings (Phase 7 wires it into Review). `POST /api/generate-exec-summary`; the model is the one picked in the
 * AI menu. Nothing is written anywhere: the caller shows `text` and decides.
 */
export function useExecSummary(): AiRequest<ExecSummaryInput> {
  const { ai } = useReportPorts();
  return useAiRequest<ExecSummaryInput>(
    (input, model, signal) => ai.execSummary({ findings: input.findings, ...(input.client ? { client: input.client } : {}), ...(model ? { model } : {}) }, signal),
    (input) => (input.findings.length === 0 || input.findings.length > EXEC_SUMMARY_MAX_FINDINGS ? 'invalid' : null),
  );
}

/** Key topics of the findings (Phase 7). `POST /api/generate-key-topics`; `text` is ONE string, 3-5 topics, one per line. */
export function useKeyTopics(): AiRequest<KeyTopicsInput> {
  const { ai } = useReportPorts();
  return useAiRequest<KeyTopicsInput>(
    (input, model, signal) => ai.keyTopics({ findings: input.findings, ...(input.client ? { client: input.client } : {}), ...(model ? { model } : {}) }, signal),
    (input) => (input.findings.length === 0 ? 'invalid' : null),
  );
}
