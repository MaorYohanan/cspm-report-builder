/**
 * THE display time zone of the whole app (decision 2026-12-01 #3: fixed, never the viewer's zone).
 * Every `date()` / `Intl.DateTimeFormat` call that renders a stored instant passes `timeZone: APP_TIME_ZONE`.
 */
export const APP_TIME_ZONE = 'Asia/Jerusalem';
