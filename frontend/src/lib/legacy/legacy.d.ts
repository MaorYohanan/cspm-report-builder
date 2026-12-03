/**
 * Ambient typing for the legacy pure modules imported through the `@legacy` alias (vite.config.ts: `@legacy` -> ../static/js/src).
 * One `declare module` per legacy file we use; keep the shapes MINIMAL (only what the SPA calls). The legacy files stay read-only.
 */
declare module '@legacy/priority-defaults.js' {
  export const SEVERITY_PRIORITY_MAP: Readonly<Record<string, string>>;
  export function defaultPriorityForSeverity(sev: unknown): string;
  export function hasPriority(priority: unknown): boolean;
}
