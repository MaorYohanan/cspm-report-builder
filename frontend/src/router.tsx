import { createBrowserRouter, type RouteObject } from 'react-router';
import { RootLayout } from './app/RootLayout';
import { RouteError } from './app/RouteError';
import { AppShell } from './components/AppShell';
import { keepParamsRouter } from './kit/layout';
import { Placeholder } from './pages/Placeholder';
import { NotFound } from './screens/_layouts';
import { SCREENS } from './screens/registry';

/** One lazy route per registry screen: `/mock/<area>/<name>`. Screens render their own layout (PageLayout / BareLayout). */
export const mockRoutes: RouteObject[] = SCREENS.map((s) => ({
  path: s.path,
  lazy: async () => ({ Component: await s.load() }),
}));

// Heavy experiment pages are code-split so the shell bundle stays small.
export const routes: RouteObject[] = [
  {
    // Pathless root: mounts the global hosts (tooltips, dialogs, toasts, palette, shortcuts help) once.
    element: <RootLayout />,
    errorElement: <RouteError />,
    HydrateFallback: () => null,
    children: [
      {
        path: '/',
        element: <AppShell />,
        children: [
          { index: true, element: <Placeholder k="overview.placeholder" /> },
          { path: 'report/findings', lazy: async () => ({ Component: (await import('./pages/ReportFindings')).ReportFindings }) },
          { path: 'products', element: <Placeholder k="overview.placeholder" /> },
          { path: 'governance', element: <Placeholder k="overview.placeholder" /> },
          { path: 'library', element: <Placeholder k="overview.placeholder" /> },
          { path: 'admin', element: <Placeholder k="overview.placeholder" /> },
          { path: '_spike', lazy: async () => ({ Component: (await import('./pages/Spike')).Spike }) },
          { path: '_screens', lazy: async () => ({ Component: (await import('./pages/ScreensIndex')).ScreensIndex }) },
          { path: '_kit', lazy: async () => ({ Component: (await import('./pages/Kit')).Kit }) },
          { path: '_kit/forms', lazy: async () => ({ Component: (await import('./pages/kit/FormsGallery')).FormsGallery }) },
          { path: '_kit/overlays', lazy: async () => ({ Component: (await import('./pages/kit/OverlaysGallery')).OverlaysGallery }) },
          { path: '_kit/data', lazy: async () => ({ Component: (await import('./pages/kit/DataGallery')).DataGallery }) },
          { path: '_kit/layout', lazy: async () => ({ Component: (await import('./pages/kit/LayoutGallery')).LayoutGallery }) },
        ],
      },
      ...mockRoutes,
      // Registry-independent catch-all: unknown addresses get a designed page inside the shell (never the router's bare error page).
      { path: '*', element: <NotFound /> },
    ],
  },
];

/** Vite BASE_URL is "/" in dev and "/app/" in production builds; the router basename has no trailing slash. */
export function createAppRouter() {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';
  // keepParamsRouter: every navigate() keeps the reviewer's ?role / ?state across pages (links do it themselves).
  return keepParamsRouter(createBrowserRouter(routes, { basename: base }));
}
