import { render, type RenderResult } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { usePrefs, type Lang } from '../../lib/prefs';

/** jsdom lacks a few browser APIs that Radix, cmdk and react-day-picker call. */
export function installDomPolyfills(): void {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => undefined;
  proto.releasePointerCapture ??= () => undefined;
  proto.scrollIntoView ??= () => undefined;
  const g = globalThis as unknown as Record<string, unknown>;
  g.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  g.DOMRect ??= class {};
  if (!window.matchMedia) {
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  }
}

export function setLang(lang: Lang): void {
  usePrefs.setState({ lang });
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
}

export interface KitRender extends RenderResult {
  user: ReturnType<typeof userEvent.setup>;
}

/** Render with a language (Hebrew/RTL by default, like the app) and a user-event instance (optionally with fake timers). */
export function renderKit(ui: ReactElement, { lang = 'he', advanceTimers }: { lang?: Lang; advanceTimers?: (ms: number) => unknown } = {}): KitRender {
  installDomPolyfills();
  setLang(lang);
  const user = advanceTimers ? userEvent.setup({ advanceTimers: (ms) => void advanceTimers(ms) }) : userEvent.setup();
  return { ...render(ui), user };
}
