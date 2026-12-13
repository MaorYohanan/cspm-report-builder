import { clearUserData } from '../../lib/userScope';
import { liveReportDoc } from './instances';

/**
 * Sign out: drop the working report from memory FIRST (reset also removes the pagehide / interval autosave writers, so nothing re-writes the key while the
 * page unloads), then remove every per-user key of this browser, then POST the server's logout (ends all of the user's sessions) and
 * navigate to its GET form (clears this browser's cookie even if the POST failed). Theme / language / density stay.
 * Security audit FE-6.
 */
export async function signOutAndClear(
  navigate: (url: string) => void = (url) => window.location.assign(url),
  post: (url: string) => Promise<unknown> = (url) => fetch(url, { method: 'POST', credentials: 'same-origin', redirect: 'manual' }),
): Promise<void> {
  try {
    liveReportDoc.getState().reset();
  } finally {
    clearUserData();
  }
  // POST = real sign-out (ends every session of this user). If it fails, the GET below still clears this browser's session.
  try {
    await post('/auth/logout');
  } catch {
    /* fall through to the GET */
  }
  navigate('/auth/logout');
}
