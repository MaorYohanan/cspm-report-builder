import { create } from 'zustand';

/**
 * Shared AI settings (parity audit A5 / C8 / E12).
 *
 * Legacy: `GET /api/health` returns `ai_enabled`, `ai_models`, `ai_default_model`; the chosen model lives in
 * localStorage `cspm.aiModel` (read-compatible) and is sent as `model` on every AI call; every AI action is hidden or
 * disabled when `ai_enabled` is false (server answers 501).
 *
 * Mock stand-in for the health response (backend/routes/ai.py GEMINI_MODELS): replaced by a real `/api/health` fetch in Phase 3.
 * `?ai=off` in the URL simulates `ai_enabled: false` so the disabled states can be shown.
 */
export const AI_MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro'] as const;
export type AiModel = (typeof AI_MODELS)[number];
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
  model: AiModel;
  setModel: (model: AiModel) => void;
  setAiEnabled: (enabled: boolean) => void;
}

export const useAiSettings = create<AiSettingsState>((set) => ({
  aiEnabled: readAiEnabled(),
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
}));
