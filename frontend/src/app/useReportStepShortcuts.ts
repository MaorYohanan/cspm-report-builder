import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { useKeepParams } from '../kit/layout';
import { isTypingTarget } from '../kit/shared/isTypingTarget';
import { ORDER } from '../screens/_layouts/reportSteps';
import { useHrefFor } from './hrefFor';

/** Alt+1..Alt+4 jump to the report steps (Details, Findings, Review, Export). Listed in the shortcuts help and the palette. */
export const STEP_SHORTCUT_KEYS = ['1', '2', '3', '4'] as const;

const isModalOpen = () => document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]') !== null;

/**
 * Global Alt+1..4 shortcuts. Scoped: ignored while typing in a field, while a dialog / menu is open (the palette is a
 * dialog), with other modifier keys, and on the sign-in pages (no app shell there). Keeps `?state` / `?role`.
 */
export function useReportStepShortcuts(): void {
  const { navigate } = useKeepParams();
  const hrefFor = useHrefFor();
  const { pathname } = useLocation();
  const onAuth = pathname.startsWith('/mock/auth/');
  useEffect(() => {
    if (onAuth) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || isTypingTarget(e.target) || isModalOpen()) return;
      // `code` (not `key`): Option+digit types a symbol on macOS.
      const i = /^Digit([1-4])$/.exec(e.code)?.[1];
      const id = i ? ORDER[Number(i) - 1] : undefined;
      if (!id) return;
      e.preventDefault();
      navigate(hrefFor(`report-${id}`));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [navigate, onAuth, hrefFor]);
}
