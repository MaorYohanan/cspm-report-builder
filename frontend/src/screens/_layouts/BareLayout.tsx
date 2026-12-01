import { DirectionProvider } from '@radix-ui/react-direction';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useI18n } from '../../i18n';
import { loc } from '../../mocks';
import { findScreenByPath } from '../registry';

export interface BareLayoutProps {
  children: ReactNode;
  /** The page h1 inside the card. Defaults to the registry title of the route; pass `false` to render your own h1. */
  title?: ReactNode | false;
  /** Tailwind max-width class of the card. */
  width?: string;
}

/** Centred card without the app shell: login and access-denied. `children` is the card content below the h1. */
export function BareLayout({ children, title, width = 'max-w-md' }: BareLayoutProps) {
  const { dir, t, lang } = useI18n();
  const { pathname } = useLocation();
  const screen = findScreenByPath(pathname);
  const heading = title === undefined ? (screen ? loc(screen.title, lang) : undefined) : title;
  return (
    <DirectionProvider dir={dir}>
      <main id="main" className="grid min-h-screen place-items-center bg-base px-4 py-10">
        <div className={`w-full ${width}`}>
          <div className="mb-6 flex items-center justify-center gap-3">
            <span aria-hidden="true" className="grid size-10 place-items-center rounded-md bg-sidebar text-md font-bold text-sidebar-strong">
              C
            </span>
            <span className="text-xl font-bold text-heading">{t('app.title')}</span>
          </div>
          <div className="rounded-xl border border-hairline bg-surface p-8 shadow-2">
            {heading !== false && heading !== undefined && <h1 className="mb-5 text-2xl font-bold text-heading">{heading}</h1>}
            {children}
          </div>
        </div>
      </main>
    </DirectionProvider>
  );
}
