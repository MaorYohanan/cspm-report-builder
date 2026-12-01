import { useCallback, useState, useSyncExternalStore } from 'react';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the value stays in memory only */
  }
}

/** String preference persisted in localStorage (keys are namespaced `cspm2_*`). */
export function useStoredString(key: string, fallback: string): [string, (v: string) => void] {
  const [value, setValue] = useState<string>(() => read(key) ?? fallback);
  const set = useCallback(
    (v: string) => {
      write(key, v);
      setValue(v);
    },
    [key],
  );
  return [value, set];
}

/** Subscribe to a CSS media query (false where matchMedia is unavailable, e.g. jsdom). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (cb: () => void) => {
      if (typeof matchMedia !== 'function') return () => undefined;
      const mq = matchMedia(query);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => (typeof matchMedia === 'function' ? matchMedia(query).matches : false),
    () => false,
  );
}
