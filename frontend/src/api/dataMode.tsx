/* eslint-disable react-refresh/only-export-components -- the hooks belong next to their provider (one import for the whole data-mode API). */
import { createContext, useContext, type ReactNode } from 'react';
import { useMatches } from 'react-router';
import { useSearchString } from './useSearch';

/**
 * Data mode of a route subtree.
 *  - `mock`: every `/mock/...` route. Screens read the fixtures and the zustand stores; no network call is ever made.
 *  - `live`: the real routes (`/`, `/products`, ...). Screens read the Flask API through react-query.
 * The default (no provider, e.g. a unit test rendering one screen) is `mock`, so every existing test keeps its behaviour.
 * The mode is constant for a mounted subtree: it is chosen by the route, never toggled at runtime.
 */
export type DataMode = 'mock' | 'live';

const DataModeContext = createContext<DataMode>('mock');

export function DataModeProvider({ mode, children }: { mode: DataMode; children: ReactNode }) {
  return <DataModeContext.Provider value={mode}>{children}</DataModeContext.Provider>;
}

export function useDataMode(): DataMode {
  return useContext(DataModeContext);
}

/** Picks the value of the current mode (both are computed by the caller, so hook order never depends on the mode). */
export const pickByMode = <T,>(mode: DataMode, mock: T, live: T): T => (mode === 'live' ? live : mock);

/** Route `handle` that declares a subtree's data mode (read by `useRouteDataMode`). */
export const dataModeHandle = (mode: DataMode): { dataMode: DataMode } => ({ dataMode: mode });

/**
 * Data mode of the CURRENT route, readable by components that live OUTSIDE the route's element (the RootLayout hosts: command
 * palette, shortcuts). Needs a data router; routes declare it with `handle: dataModeHandle(...)`.
 */
export function useRouteDataMode(): DataMode {
  const matches = useMatches();
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const h = matches[i]?.handle as { dataMode?: DataMode } | undefined;
    if (h?.dataMode) return h.dataMode;
  }
  return 'mock';
}

/**
 * The mode the NAVIGATION should resolve links in. A live page is `live`. A demo page that was reached from the live app
 * (its screen is not wired yet, so its link carries `?shell=live`) is data-mock but shell-live: its sidebar, tabs and palette
 * keep pointing at the live routes of wired screens, so a user never gets stuck inside the demo world.
 */
export function useShellMode(): DataMode {
  const mode = useDataMode();
  const search = useSearchString();
  return mode === 'live' || new URLSearchParams(search).get('shell') === 'live' ? 'live' : 'mock';
}
