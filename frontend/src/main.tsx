import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import './styles/index.css';
import { registerWorkingReportSource } from './data/report/register';
import { initPrefs } from './lib/prefs';
import { rehydrateReadNotifications } from './app/shellStore';
import { resolveStorageUserUntilKnown } from './lib/userScope';
import { createAppRouter } from './router';

// Set <html data-theme data-density lang dir> BEFORE the first render: no flash of the wrong theme,
// no inline script needed (strict CSP friendly).
initPrefs();

// The live working report is what "Save a version" stores (data/versions.ts seam). Lazy: nothing is read from storage until a save asks.
registerWorkingReportSource();

// The report's localStorage keys are per signed-in user (lib/userScope.ts, security audit FE-6 / N10) and the report store hydrates synchronously on first use,
// so the user is resolved BEFORE the first render. A slow or unreachable /api/me never falls back to the shared unscoped keys: it is retried (with a short
// notice) and nothing reads or writes the autosave until the answer is definitive (a user, or sign-in off / not signed in).
const root = document.getElementById('root')!;
void resolveStorageUserUntilKnown({
  onWaiting: () => {
    root.textContent = 'מתחבר לשרת… / Connecting to the server…';
  },
}).then(() => {
  rehydrateReadNotifications(); // the shell store was created at import time, before the scope was known
  // The react-query client lives in the RootLayout (src/app/RootLayout.tsx), where the data mode of the route is known too.
  createRoot(root).render(
    <StrictMode>
      <RouterProvider router={createAppRouter()} />
    </StrictMode>,
  );
});
