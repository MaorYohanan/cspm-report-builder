import { createBrowserRouter, type RouteObject } from 'react-router';
import { dataModeHandle } from './api/dataMode';
import { RootLayout } from './app/RootLayout';
import { RouteError } from './app/RouteError';
import { ProductIndexRedirect, ScreenRedirect } from './app/LiveRedirects';
import { LIVE_ROUTES, isLiveAppPath } from './app/liveRoutes';
import { AppShell } from './components/AppShell';
import { keepParamsRouter, setLiveAppDetector } from './kit/layout';
import { NotFound } from './screens/_layouts';
import { SCREEN_BY_ID, SCREENS } from './screens/registry';

/** One lazy route per registry screen: `/mock/<area>/<name>`. Screens render their own layout (PageLayout / BareLayout). */
export const mockRoutes: RouteObject[] = SCREENS.map((s) => ({
  path: s.path,
  lazy: async () => ({ Component: await s.load() }),
}));

// A hard-coded `/mock/...` link written on a live page gets `?shell=live` (see kit/layout/keepParams.ts).
setLiveAppDetector(isLiveAppPath);

const toScreen = (screenId: string) => <ScreenRedirect screenId={screenId} />;

/**
 * The LIVE routes (data mode `live`): the same screen components as the mock routes, mounted at the real addresses of
 * `src/app/liveRoutes.ts`. Each screen renders its own PageLayout. Area landing pages without a page of their own redirect to
 * their first screen.
 */
export const liveRoutes: RouteObject[] = [
  ...Object.entries(LIVE_ROUTES).map<RouteObject>(([id, path]) => {
    const screen = SCREEN_BY_ID.get(id);
    if (!screen) throw new Error(`live route for unknown screen ${id}`);
    return { path, lazy: async () => ({ Component: await screen.load() }) };
  }),
  { path: '/products/:productId', element: <ProductIndexRedirect /> },
  { path: '/governance', element: toScreen('gov-exceptions') },
  { path: '/admin', element: toScreen('admin-users') },
  { path: '/library', element: toScreen('library') },
];

/**
 * Design-review / developer routes: the kit galleries (`/_kit/*`), `/_spike`, `/_screens` and every `/mock/*` screen. They exist only when `DEMO_TOOLS`
 * is on (dev server, or a build made with VITE_DEMO_TOOLS=true); the product build registers none of them, so they answer with the live NotFound page
 * (security audit FE-7). Nothing in the live app links to them: live links resolve through `hrefFor` to the real addresses of liveRoutes.ts.
 */
// Same expression as `DEMO_TOOLS` (app/demo.ts), written inline so the bundler sees the build-time constants and drops the dead branch AND its lazy chunks.
const showDemoRoutes: boolean = import.meta.env.DEV || import.meta.env.VITE_DEMO_TOOLS === 'true';
const demoRoutes: RouteObject[] = showDemoRoutes
  ? [
      {
        // Design-review / developer pages inside the kit shell: fixtures only.
        element: <AppShell />,
        handle: dataModeHandle('mock'),
        children: [
          { path: '/_spike', lazy: async () => ({ Component: (await import('./pages/Spike')).Spike }) },
          { path: '/_screens', lazy: async () => ({ Component: (await import('./pages/ScreensIndex')).ScreensIndex }) },
          { path: '/_kit', lazy: async () => ({ Component: (await import('./pages/Kit')).Kit }) },
          { path: '/_kit/forms', lazy: async () => ({ Component: (await import('./pages/kit/FormsGallery')).FormsGallery }) },
          { path: '/_kit/overlays', lazy: async () => ({ Component: (await import('./pages/kit/OverlaysGallery')).OverlaysGallery }) },
          { path: '/_kit/data', lazy: async () => ({ Component: (await import('./pages/kit/DataGallery')).DataGallery }) },
          { path: '/_kit/layout', lazy: async () => ({ Component: (await import('./pages/kit/LayoutGallery')).LayoutGallery }) },
        ],
      },
      // Mock screens (the Phase 2 design review): fixtures and stores, never the network.
      { handle: dataModeHandle('mock'), children: mockRoutes },
      { path: '/mock/*', handle: dataModeHandle('mock'), element: <NotFound /> },
    ]
  : [];

// Heavy experiment pages are code-split so the shell bundle stays small.
export const routes: RouteObject[] = [
  {
    // Pathless root: provides the query client + data mode and mounts the global hosts (tooltips, dialogs, toasts, palette, shortcuts help) once.
    element: <RootLayout />,
    errorElement: <RouteError />,
    HydrateFallback: () => null,
    children: [
      // Live app: real data through src/data hooks.
      { handle: dataModeHandle('live'), children: liveRoutes },
      ...demoRoutes,
      // Registry-independent catch-all: unknown addresses get a designed page inside the shell (never the router's bare error page).
      { path: '*', handle: dataModeHandle('live'), element: <NotFound /> },
    ],
  },
];

/** Vite BASE_URL is "/" in dev and "/app/" in production builds; the router basename has no trailing slash. */
export function createAppRouter() {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';
  // keepParamsRouter: every navigate() keeps the reviewer's ?role / ?state across pages (links do it themselves).
  return keepParamsRouter(createBrowserRouter(routes, { basename: base }));
}
