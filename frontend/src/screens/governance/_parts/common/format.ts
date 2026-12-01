import { useMemo } from 'react';
import { useI18n } from '../../../../i18n';

/** The mock world runs in the organisation's time zone so screenshots and tests never depend on the machine. */
export const MOCK_TZ = 'Asia/Jerusalem';

export interface Fmt {
  /** 30 Nov 2026 */
  date: (iso: string | null | undefined) => string;
  /** 30 Nov 2026, 12:16 */
  dateTime: (iso: string | null | undefined) => string;
  /** 12:16 */
  time: (iso: string | Date | null | undefined) => string;
  bytes: (n: number) => string;
}

/** Locale-aware formatters (he-IL / en-GB) bound to the active language. */
export function useFmt(): Fmt {
  const { date, n } = useI18n();
  return useMemo<Fmt>(
    () => ({
      date: (iso) => (iso ? date(iso.length === 10 ? `${iso}T12:00:00+02:00` : iso, { dateStyle: 'medium', timeZone: MOCK_TZ }) : '-'),
      dateTime: (iso) => (iso ? date(iso, { dateStyle: 'medium', timeStyle: 'short', timeZone: MOCK_TZ }) : '-'),
      time: (iso) => (iso ? date(iso, { timeStyle: 'short', timeZone: MOCK_TZ }) : '-'),
      bytes: (b) => (b < 1024 * 1024 ? `${n(Math.round(b / 1024))} KB` : `${n(b / (1024 * 1024), { maximumFractionDigits: 1 })} MB`),
    }),
    [date, n],
  );
}
