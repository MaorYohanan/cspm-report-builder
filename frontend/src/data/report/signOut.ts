import { clearUserData } from '../../lib/userScope';
import { liveReportDoc } from './instances';

/**
 * Sign out: drop the working report from memory FIRST (reset also removes the pagehide / interval autosave writers, so nothing re-writes the key while the
 * page unloads), then remove every per-user key of this browser, then go to the server's logout route. Theme / language / density stay.
 * Security audit FE-6.
 */
export function signOutAndClear(navigate: (url: string) => void = (url) => window.location.assign(url)): void {
  try {
    liveReportDoc.getState().reset();
  } finally {
    clearUserData();
    navigate('/auth/logout');
  }
}
