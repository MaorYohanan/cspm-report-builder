import { useContext } from 'react';
import { UNSAFE_LocationContext } from 'react-router';

/**
 * The current query string, or '' when no router is mounted (an isolated screen in a unit test or a gallery). The session and
 * data-mode hooks run everywhere, so they must not require a router the way `useSearchParams` does.
 */
export function useSearchString(): string {
  return useContext(UNSAFE_LocationContext)?.location.search ?? '';
}
