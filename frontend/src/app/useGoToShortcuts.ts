import { useEffect, useRef } from 'react';
import { useKeepParams } from '../kit/layout';
import { isTypingTarget } from '../kit/shared/isTypingTarget';
import { useHrefFor } from './hrefFor';

/** "G then O/R/P" go-to shortcuts listed in the shortcuts help (Overview, current Report, Products). */
const TARGETS: Record<string, string> = {
  o: 'overview',
  r: 'report-findings',
  p: 'products-registry',
};
const CHORD_MS = 1500;

/** Two-key chord: press G, then one of O / R / P within a moment. Ignored while typing and with modifier keys. */
export function useGoToShortcuts(): void {
  const { navigate } = useKeepParams();
  const hrefFor = useHrefFor();
  const armedAt = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      const key = e.key.toLowerCase();
      const armed = Date.now() - armedAt.current < CHORD_MS;
      if (armed && TARGETS[key]) {
        armedAt.current = 0;
        e.preventDefault();
        navigate(hrefFor(TARGETS[key]!));
        return;
      }
      armedAt.current = key === 'g' ? Date.now() : 0;
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [navigate, hrefFor]);
}
