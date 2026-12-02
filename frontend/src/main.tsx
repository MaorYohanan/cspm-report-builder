import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import './styles/index.css';
import { initPrefs } from './lib/prefs';
import { createAppRouter } from './router';

// Set <html data-theme data-density lang dir> BEFORE the first render: no flash of the wrong theme,
// no inline script needed (strict CSP friendly).
initPrefs();

// The react-query client lives in the RootLayout (src/app/RootLayout.tsx), where the data mode of the route is known too.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={createAppRouter()} />
  </StrictMode>,
);
