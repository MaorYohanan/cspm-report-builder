/**
 * THE finding-priority model (decision 2026-12-01 #1).
 *
 * STORED value = the legacy Hebrew treatment-priority string (the `<option value>` of `#f-priority-select` in the legacy
 * index.html). Free custom text is also valid (legacy "אחר (טקסט חופשי)"), and "" means not set.
 * `P1..P4` / `FU` are DISPLAY codes only, 1:1 with the five stored tiers:
 *   מיידי (0–7 ימים) = P1 | גבוהה (עד 30 ימים) = P2 | בינונית (30–60 ימים) = P3 | נמוכה (60–120 ימים) = P4 | למעקב = FU.
 * Sources: static/js/src/priority-defaults.js (severity defaults, BL-39 / BL-09), findings.js getDaysForPriority /
 * calcDueDate (due dates), i18n.js (English labels). Backend mirror: backend/services/priority_defaults.py.
 */
export const PRIORITY_TIERS = [
  { value: 'מיידי (0–7 ימים)', code: 'P1', days: 7, en: 'Immediate (0–7 days)' },
  { value: 'גבוהה (עד 30 ימים)', code: 'P2', days: 30, en: 'High (up to 30 days)' },
  { value: 'בינונית (30–60 ימים)', code: 'P3', days: 60, en: 'Medium (30–60 days)' },
  { value: 'נמוכה (60–120 ימים)', code: 'P4', days: 120, en: 'Low (60–120 days)' },
  { value: 'למעקב', code: 'FU', days: 180, en: 'Follow-up' },
] as const;

export type PriorityTier = (typeof PRIORITY_TIERS)[number];
/** The five stored tier strings, in rank order (most urgent first). */
export const PRIORITY_VALUES: readonly string[] = PRIORITY_TIERS.map((t) => t.value);
/** A stored priority: one of the tier strings, custom free text, or "". */
export type PriorityValue = string;

/** Mirror of SEVERITY_PRIORITY_MAP in priority-defaults.js. `info` intentionally has no default. */
export const SEVERITY_PRIORITY_MAP: Readonly<Record<'critical' | 'high' | 'medium' | 'low', string>> = {
  critical: 'מיידי (0–7 ימים)',
  high: 'גבוהה (עד 30 ימים)',
  medium: 'בינונית (30–60 ימים)',
  low: 'נמוכה (60–120 ימים)',
};

const tierOf = (priority: string): PriorityTier | undefined => PRIORITY_TIERS.find((t) => t.value === priority);

/** Default priority for a severity, or "" when the severity has none (info, unknown). */
export function defaultPriorityForSeverity(severity: string): string {
  const key = severity.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SEVERITY_PRIORITY_MAP, key) ? SEVERITY_PRIORITY_MAP[key as keyof typeof SEVERITY_PRIORITY_MAP] : '';
}

/** A priority counts as set when it is a non-blank string (custom free text is valid). */
export const hasPriority = (priority: string | null | undefined): boolean => typeof priority === 'string' && priority.trim() !== '';

/** Fill a missing priority from the severity; never overwrites a set one (`applyPriorityDefault`). */
export const withPriorityDefault = (priority: string | null | undefined, severity: string): string => (hasPriority(priority) ? (priority as string) : defaultPriorityForSeverity(severity));

/**
 * Severity edit (`followSeverityChange`): the priority follows the new severity ONLY if it is empty or still equals the
 * OLD severity's default. A manually chosen or custom priority is never overwritten. Returns the priority to store.
 */
export function followSeverityChange(priority: string | null | undefined, oldSeverity: string, newSeverity: string): string {
  const current = hasPriority(priority) ? (priority as string) : '';
  if (current !== '' && current !== defaultPriorityForSeverity(oldSeverity)) return current;
  return defaultPriorityForSeverity(newSeverity);
}

/** Is it one of the five stored tiers (as opposed to custom text or empty)? */
export const isKnownPriority = (priority: string): boolean => tierOf(priority) !== undefined;

/** Display code: P1..P4 / FU for a tier, the custom text itself otherwise, "" when unset. */
export const priorityCode = (priority: string | null | undefined): string => (priority ? (tierOf(priority)?.code ?? priority) : '');

/** Localised label: the Hebrew string is the stored value; English comes from the table; custom text is shown as typed. */
export function priorityLabel(priority: string | null | undefined, lang: 'he' | 'en'): string {
  if (!priority) return '';
  const tier = tierOf(priority);
  return tier ? (lang === 'en' ? tier.en : tier.value) : priority;
}

/** Sort rank (0 = most urgent). Custom text and unset sort last. */
export const priorityRank = (priority: string | null | undefined): number => {
  const i = PRIORITY_TIERS.findIndex((t) => t.value === priority);
  return i === -1 ? PRIORITY_TIERS.length : i;
};

/** Days added to the report date for the due date; null for custom / unset (legacy `getDaysForPriority`). */
export const daysForPriority = (priority: string | null | undefined): number | null => tierOf(priority ?? '')?.days ?? null;

/** Due date (ISO yyyy-mm-dd) = report date + the tier's days (legacy `calcDueDate`); "" when either is missing. */
export function dueDateFor(reportDateIso: string | null | undefined, priority: string | null | undefined): string {
  const days = daysForPriority(priority);
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(reportDateIso ?? '');
  if (!days || !match) return '';
  const base = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}
