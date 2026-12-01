/**
 * Demo-only tools of the mock phase (the "view as <role>" switch and the screens index in the profile menu).
 * On in dev builds and in any build made with `VITE_DEMO_TOOLS=true`; the real product build leaves them out.
 *
 * The URL parameters `?role=`, `?state=` and `?ai=off` belong to the same family: they exist only to preview roles, screen states and the
 * "AI unavailable" state in the mock. Phase 3 replaces them with the real session (`/api/me`) and `/api/health`, so they must not
 * survive into the production build.
 */
export const DEMO_TOOLS: boolean = import.meta.env.DEV || import.meta.env.VITE_DEMO_TOOLS === 'true';
