/**
 * Demo-only tools of the mock phase (the "view as <role>" switch and the screens index in the profile menu).
 * On in dev builds and in any build made with `VITE_DEMO_TOOLS=true`; the real product build leaves them out.
 */
export const DEMO_TOOLS: boolean = import.meta.env.DEV || import.meta.env.VITE_DEMO_TOOLS === 'true';
