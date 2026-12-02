import { useDataMode, useShellMode } from '../api/dataMode';
import { LIVE_WIRED } from './liveRoutes';

/**
 * Should the page of `screenId` carry the "demo data" chip? Yes whenever the user is inside the live app (a live route, or a
 * demo page reached from one: `?shell=live`) and this screen does not read real data: a screen counts as wired only when its
 * LIVE route renders it (data mode live) AND it is listed in LIVE_WIRED. Pure mock pages (plain /mock links, tests) never show it.
 */
export function useShowDemoChip(screenId: string | undefined): boolean {
  const mode = useDataMode();
  const shell = useShellMode();
  if (shell !== 'live') return false;
  return !(mode === 'live' && screenId !== undefined && LIVE_WIRED.has(screenId));
}
