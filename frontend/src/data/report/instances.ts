import { mockReportSnapshot } from '../../mocks/reportDoc';
import type { StorageLike } from '../../lib/report/persistence';
import { createReportDocStore, type ReportDocStore } from './store';

/**
 * The two instances of the report-document store. Screens never pick one directly: `hooks.ts` calls the hooks of BOTH and
 * `pickByMode` chooses (the README contract), so hook order never depends on the mode.
 *
 *  - LIVE: real `localStorage` (the legacy autosave key), starts empty, hydrated lazily by the first live consumer. It can never
 *    contain fixture data: nothing seeds it, and `src/data/report` + `src/lib/report` may not import `src/mocks` (lint + test).
 *  - MOCK: no storage, seeded from `mocks/reportDoc.ts` (the only fixture seed), reset by reloading the page.
 */

/** `window.localStorage` resolved at CALL time: reading the property itself can throw when storage is blocked, and the adapters catch that. */
export const browserStorage: StorageLike = {
  getItem: (k) => window.localStorage.getItem(k),
  setItem: (k, v) => window.localStorage.setItem(k, v),
  removeItem: (k) => window.localStorage.removeItem(k),
};

export const liveReportDoc: ReportDocStore = createReportDocStore({ storage: browserStorage });
export const mockReportDoc: ReportDocStore = createReportDocStore({ storage: null, seed: mockReportSnapshot, target: null });
