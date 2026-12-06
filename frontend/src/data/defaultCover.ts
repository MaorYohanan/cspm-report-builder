/**
 * The DEFAULT cover image of the report HTML (Phase 7, package D).
 *
 * The legacy page (`static/js/src/findings.js` ~2662-2676) fetches `/assets/cover.png` once at start, reads it as a data URL and uses it as the cover
 * whenever the report has no custom cover. A failed fetch is silent: the report is then built with no cover image. This module is the same thing as a
 * small cached loader: `loadDefaultCover()` resolves the data URL, or `null` when there is none. It never rejects.
 *
 * Where the file comes from (verified in `app.py`):
 *  - Flask serves `assets/` at `/assets/<file>` (`serve_assets`), and `/assets/` is an OPEN prefix (no sign-in needed). It is NOT under `/app/`: the built
 *    React app is served at `/app/` and its own hashed bundle lives at `/app/assets/...`, a different path. The fetch therefore uses the ABSOLUTE path
 *    `/assets/cover.png`, which is the right file when the page is served by Flask (production, Docker, `/app/`).
 *  - The Vite dev server (`npm run dev` / `dev:live`) proxies only `/api` and `/auth`. `/assets/cover.png` is then answered by Vite's single-page
 *    fallback with `index.html` and status 200. The legacy code would have read that HTML as the "image"; this loader checks the content type
 *    (`image/*`) and treats anything else as "no cover". So under the dev proxy the default cover is absent (the report is built without it) unless
 *    `/assets` is added to the proxy in `vite.config.ts`.
 *  - The file is about 6.4 MB (about 8.5 MB as base64) and goes into EVERY report HTML that has no custom cover; the 20 MB request cap counts it.
 *
 * Only a success is cached (a blip does not turn the cover off for the whole session); concurrent callers share one request.
 */

export const DEFAULT_COVER_URL = '/assets/cover.png';

type Fetch = (input: string) => Promise<Response>;

let cached: string | null = null;
let inflight: Promise<string | null> | null = null;

/** Bytes -> base64 in slices (a 6 MB `String.fromCharCode(...bytes)` would overflow the argument limit). */
function toBase64(bytes: Uint8Array): string {
  const SLICE = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += SLICE) binary += String.fromCharCode(...bytes.subarray(i, i + SLICE));
  return btoa(binary);
}

async function fetchCover(fetchImpl: Fetch): Promise<string | null> {
  try {
    const res = await fetchImpl(DEFAULT_COVER_URL);
    if (!res.ok) return null;
    const type = (res.headers.get('Content-Type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    if (!type.startsWith('image/')) return null;
    // The data URL `FileReader.readAsDataURL` gives the legacy page (`data:<type>;base64,<bytes>`), built from the bytes directly.
    return `data:${type};base64,${toBase64(new Uint8Array(await res.arrayBuffer()))}`;
  } catch {
    return null;
  }
}

/** The default cover as a data URL, or `null` (missing, not an image, network error). Cached after the first success. */
export function loadDefaultCover(fetchImpl: Fetch = (url) => fetch(url)): Promise<string | null> {
  if (cached !== null) return Promise.resolve(cached);
  if (inflight) return inflight;
  inflight = fetchCover(fetchImpl).then((dataUrl) => {
    inflight = null;
    if (dataUrl !== null) cached = dataUrl;
    return dataUrl;
  });
  return inflight;
}

/** Test helper: forget the cached cover. */
export function resetDefaultCoverCache(): void {
  cached = null;
  inflight = null;
}
