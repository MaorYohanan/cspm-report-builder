/**
 * Ambient typing for the legacy SMART TEMPLATE modules imported through the `@legacy` alias (vite.config.ts: `@legacy` -> ../static/js/src).
 * Minimal on purpose: only what `lib/report/templates/*` calls. The legacy files stay read-only and are never copied; the typed facade
 * lives in `src/lib/report/templates/`. (`legacy.d.ts` holds the other legacy modules.)
 */
declare module '@legacy/template-fill.js' {
  /** `{fields, missing}` of every builder: `missing` names the `<PLACEHOLDERS>` left in the text. */
  export interface LegacyBuilt {
    fields: { title: string; description: string; impact: string; recs: string; technicalAdd?: string[] };
    missing: string[];
  }
  /** What a form / finding gives the extractors: text or line arrays. */
  export interface LegacyTemplateSource {
    title?: string;
    description?: string;
    impact?: string;
    technical?: string | readonly string[];
    recs?: string | readonly string[];
  }
  export const EAPM_VARIANTS: readonly string[];
  export function extractEapmData(src: LegacyTemplateSource): Record<string, unknown>;
  export function buildEapmFinding(variant: string, data: Record<string, unknown>): LegacyBuilt | null;
  export function pickEapmVariant(data: Record<string, unknown>): string | null;
}

declare module '@legacy/secret-fill.js' {
  import type { LegacyBuilt, LegacyTemplateSource } from '@legacy/template-fill.js';
  export const SECRET_VARIANTS: readonly string[];
  export function extractSecretData(src: LegacyTemplateSource): Record<string, unknown>;
  export function buildSecretFinding(variant: string, data: Record<string, unknown>, currentTitle: string): LegacyBuilt | null;
  export function pickSecretVariant(data: Record<string, unknown>): string | null;
}

declare module '@legacy/config-fill.js' {
  import type { LegacyBuilt, LegacyTemplateSource } from '@legacy/template-fill.js';
  export const CONFIG_VARIANTS: readonly string[];
  export function configDropdownEntries(): Array<{ category: string; smart: string; title: string; severity: string }>;
  export function extractConfigData(src: LegacyTemplateSource): Record<string, unknown>;
  export function pickConfigVariant(category: string, title: string): string | null;
  export function buildConfigFinding(variant: string, data: Record<string, unknown>, currentTitle: string): LegacyBuilt | null;
  /** Adds `add` lines (de-duplicated by URL) before the first Reference line; returns a NEW list. */
  export function mergeTechnicalLines(technical: readonly string[] | string, add: readonly string[]): string[];
}

declare module '@legacy/vpc-fill.js' {
  import type { LegacyBuilt } from '@legacy/template-fill.js';
  export const VPC_MULTI: string;
  export const VPC_MULTI_TITLE: string;
  export function isVpcMultiTitle(title: string): boolean;
  export function buildVpcFinding(currentDescription: string): LegacyBuilt;
}

declare module '@legacy/apply-templates.js' {
  /** The legacy finding shape the planner reads and `applyPlan` writes (`recs` and `technical` are line arrays). */
  export interface LegacyPlannable {
    category: string;
    title: string;
    description: string;
    impact: string;
    recs: string[];
    technical: string[];
  }
  export interface LegacyPlanItem<T extends LegacyPlannable = LegacyPlannable> {
    finding: T;
    fields: { title: string; description: string; impact: string; recs: string; technicalAdd?: string[] };
  }
  /** Findings a template fits COMPLETELY (no `<PLACEHOLDER>` left). Changes nothing. */
  export function planTemplates<T extends LegacyPlannable>(findings: readonly T[]): Array<LegacyPlanItem<T>>;
  /** Writes the plan INTO its findings (mutates them); returns the number changed. The title is never rewritten. */
  export function applyPlan<T extends LegacyPlannable>(plan: ReadonlyArray<LegacyPlanItem<T>>): number;
}
