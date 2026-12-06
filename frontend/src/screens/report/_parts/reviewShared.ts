import { useCallback, useEffect, useRef } from 'react';

/** Timer that is cleared on unmount (the AI progress simulations). */
export function useTimers() {
  const ids = useRef<number[]>([]);
  const clear = useCallback(() => {
    ids.current.forEach((i) => window.clearTimeout(i));
    ids.current = [];
  }, []);
  useEffect(() => clear, [clear]);
  const later = useCallback((fn: () => void, ms: number) => {
    ids.current.push(window.setTimeout(fn, ms));
  }, []);
  return { later, clear };
}
