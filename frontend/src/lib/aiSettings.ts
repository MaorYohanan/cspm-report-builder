import { create } from 'zustand';

/**
 * Shared AI settings (parity audit A5 / C8 / E12).
 *
 * Legacy: `GET /api/health` returns `ai_enabled`, `ai_models`, `ai_default_model`; the chosen model lives in
 * localStorage `cspm.aiModel` (read-compatible) and is sent as `model` on every AI call; every AI action is hidden or
 * disabled when `ai_enabled` is false (server answers 501).
 *
 * LIVE: `useAiCapabilities()` (`data/ai.ts`) fetches `/api/health` and feeds it through `setCapabilities` below (Phase 5, package E).
 * MOCK: nothing is fetched; the constants below stand in for the health response (backend/routes/ai.py GEMINI_MODELS) and
 * `?ai=off` in the URL simulates `ai_enabled: false` so the disabled states can be shown.
 */
export const AI_MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro'] as const;
/** A model id. The server's list (`/api/health.ai_models`) wins over the constant above once it is known. */
export type AiModel = string;
export const AI_DEFAULT_MODEL: AiModel = AI_MODELS[0];
export const AI_MODEL_STORAGE_KEY = 'cspm.aiModel';

function readSavedModel(): AiModel {
  try {
    const saved = window.localStorage.getItem(AI_MODEL_STORAGE_KEY) ?? '';
    return (AI_MODELS as readonly string[]).includes(saved) ? (saved as AiModel) : AI_DEFAULT_MODEL;
  } catch {
    return AI_DEFAULT_MODEL;
  }
}

function readRawSavedModel(): string {
  try {
    return window.localStorage.getItem(AI_MODEL_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function readAiEnabled(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('ai') !== 'off';
  } catch {
    return true;
  }
}

interface AiSettingsState {
  /** Mirrors `/api/health.ai_enabled`. When false every AI control is disabled with a hint, never hidden silently. */
  aiEnabled: boolean;
  /** The models the server offers (`/api/health.ai_models`); the constant list until the server answered. */
  models: readonly string[];
  /** The model the server uses when none is sent (`/api/health.ai_default_model`). */
  defaultModel: string;
  /** The selected model: the saved choice when the server offers it, else the server default (the saved choice itself is left alone). */
  model: AiModel;
  setModel: (model: AiModel) => void;
  setAiEnabled: (enabled: boolean) => void;
  /** Feeds the server's capabilities in (live mode only). An empty / missing model list keeps the current one. */
  setCapabilities: (caps: { aiEnabled: boolean; models?: readonly string[]; defaultModel?: string | null }) => void;
}

export const useAiSettings = create<AiSettingsState>((set) => ({
  aiEnabled: readAiEnabled(),
  models: AI_MODELS,
  defaultModel: AI_DEFAULT_MODEL,
  model: readSavedModel(),
  setModel: (model) => {
    try {
      window.localStorage.setItem(AI_MODEL_STORAGE_KEY, model);
    } catch {
      /* private mode / quota: selection simply is not persisted */
    }
    set({ model });
  },
  setAiEnabled: (aiEnabled) => set({ aiEnabled }),
  setCapabilities: ({ aiEnabled, models, defaultModel }) =>
    set((st) => {
      const list = models && models.length > 0 ? models : st.models;
      const def = defaultModel && list.includes(defaultModel) ? defaultModel : (list[0] ?? st.defaultModel);
      const saved = readRawSavedModel();
      const picked = list.includes(st.model) ? st.model : list.includes(saved) ? saved : def;
      return { aiEnabled, models: list, defaultModel: def, model: picked };
    }),
}));
