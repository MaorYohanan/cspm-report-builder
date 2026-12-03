import { ApiError, kindOfStatus } from './errors';

/**
 * Typed JSON client for the Flask API (same origin; the Vite dev server proxies /api and /auth to 127.0.0.1:8765).
 * Global behaviours (wiring spec section 1):
 *   401 -> full-page navigation to the server route `/auth/login` (a Flask route at the ORIGIN root, outside the /app/ router basename)
 *   403 -> `onForbidden` (the session query refetches /api/me: roles are re-read from the DB on every request) + a typed error
 *   429 -> typed, retryable `rateLimit` error; 413 -> `tooLarge`; fetch failure -> `network`; 5xx -> `server`
 * Errors carry a `kind`; screens translate kinds to i18n keys (errorMessages.ts). No Hebrew in the SPA.
 */

export type QueryValue = string | number | boolean | undefined | null;

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Serialised as `?a=1&b=2`; undefined, null and empty strings are skipped. */
  query?: Readonly<Record<string, QueryValue>>;
  /** JSON body (sets Content-Type). */
  body?: unknown;
  /** Multipart body (a file upload). The browser sets the Content-Type with the boundary itself; use instead of `body`. */
  formData?: FormData;
  signal?: AbortSignal;
  /** Skip the global 401 / 403 side effects (used by the session probe itself). */
  quiet?: boolean;
}

export interface ApiClientHooks {
  /** Default: `window.location.assign('/auth/login')`. */
  navigateToLogin: () => void;
  /** Default: no-op until the session layer registers its invalidation. */
  onForbidden: () => void;
}

let hooks: ApiClientHooks = {
  navigateToLogin: () => window.location.assign('/auth/login'),
  onForbidden: () => undefined,
};
let loginNavigationStarted = false;

/** Override the global side effects (tests, the session layer). Returns a function that restores the previous hooks. */
export function configureApiClient(next: Partial<ApiClientHooks>): () => void {
  const prev = hooks;
  hooks = { ...hooks, ...next };
  return () => {
    hooks = prev;
  };
}

/** Start the full-page navigation to the login route, once per page load (a burst of 401s must not start it repeatedly). */
export function goToLogin(): void {
  if (loginNavigationStarted) return;
  loginNavigationStarted = true;
  hooks.navigateToLogin();
}

/** Test helper: re-arm the "navigate to login once" guard. */
export function resetApiClientState(): void {
  loginNavigationStarted = false;
}

export function buildUrl(path: string, query?: ApiRequestOptions['query']): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${path}${path.includes('?') ? '&' : '?'}${qs}` : path;
}

/** `{error: "Product not found"}` | `{error: "draft_exists", message: "..."}` | non-JSON (Flask's HTML 413 page, WWW-Authenticate text). */
async function readBody(res: Response): Promise<unknown> {
  const text = await res.text().catch(() => '');
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

const CODE_RE = /^[a-z][a-z0-9_]*$/;
/** Fields a product 400 can name (products.py `_validate_product_fields`). */
const NAMED_FIELD_RE = /^(name|owner|ownerEmail|env|subscriptionIds|scanFrequency)\b/;
const MISSING_FIELD_RE = /^(?:Missing required field|Invalid field value): (\w+)/;

/** Pure: turns a non-2xx response (status + parsed body) into an ApiError. Exported for the client's tests. */
export function toApiError(status: number, body: unknown): ApiError {
  const obj = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : null;
  const rawError = obj && typeof obj.error === 'string' ? obj.error : undefined;
  const rawMessage = obj && typeof obj.message === 'string' ? obj.message : undefined;
  // A machine code is the `code` key (the admin / governance routes, BL-63) or, for `draft_exists` and the old `duplicate`, the `error` value itself;
  // every other `error` is a sentence.
  const rawCode = obj && typeof obj.code === 'string' ? obj.code : undefined;
  const code = rawCode && CODE_RE.test(rawCode) ? rawCode : rawError && CODE_RE.test(rawError) ? rawError : undefined;
  const message = rawMessage ?? rawError ?? (typeof body === 'string' && body ? body.slice(0, 200) : `HTTP ${status}`);
  let field: string | undefined;
  if (status === 400 && rawError) field = NAMED_FIELD_RE.exec(rawError)?.[1] ?? MISSING_FIELD_RE.exec(rawError)?.[1];
  // A code that names its own field (`too_long` on a template): the body says which one.
  if (status === 400 && rawCode && obj && typeof obj.field === 'string' && CODE_RE.test(obj.field)) field = obj.field;
  // Flask's own 413 page and the proxy's plain-text errors have no JSON; the status alone decides the kind.
  return new ApiError({ status, kind: kindOfStatus(status), message, ...(code ? { code } : {}), ...(field ? { field } : {}), body });
}

/** The request + the shared error handling (401 / 403 side effects, typed errors). Returns the response only when it is 2xx. */
async function perform(path: string, opts: ApiRequestOptions, accept: string): Promise<Response> {
  const { method = 'GET', query, body, formData, signal, quiet = false } = opts;
  const headers: Record<string, string> = { Accept: accept };
  const init: RequestInit = { method, credentials: 'same-origin', headers };
  if (signal) init.signal = signal;
  if (formData !== undefined) {
    init.body = formData;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(buildUrl(path, query), init);
  } catch (cause) {
    if (signal?.aborted) throw cause;
    throw new ApiError({ status: 0, kind: 'network', message: cause instanceof Error ? cause.message : 'Network error' });
  }

  if (res.ok) return res;

  const error = toApiError(res.status, await readBody(res));
  if (!quiet) {
    if (error.kind === 'unauthorized') {
      goToLogin();
    } else if (error.kind === 'forbidden') {
      hooks.onForbidden();
    }
  }
  throw error;
}

export async function apiFetch<T>(path: string, opts: ApiRequestOptions = {}): Promise<T> {
  return (await readBody(await perform(path, opts, 'application/json'))) as T;
}

/** A downloaded file: the bytes are never decoded, logged or cached by the client. */
export interface DownloadedFile {
  blob: Blob;
  /** From `Content-Disposition` (path separators stripped), else `fallbackName`. */
  filename: string;
  contentType: string;
}

/** Pure: the file name of a `Content-Disposition` header (`filename*=UTF-8''...` wins over `filename="..."`), or null. */
export function filenameFromDisposition(header: string | null | undefined): string | null {
  if (!header) return null;
  const decode = (v: string): string => {
    try {
      return decodeURIComponent(v);
    } catch {
      return v;
    }
  };
  const star = /filename\*\s*=\s*utf-8''([^;]+)/i.exec(header);
  const quoted = /filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(header);
  const bare = /filename\s*=\s*([^;"]+)/i.exec(header);
  const raw = star?.[1] ? decode(star[1].trim()) : quoted?.[1] ? quoted[1].replace(/\\(.)/g, '$1') : (bare?.[1]?.trim() ?? '');
  const name = raw.split(/[\\/]/).pop()?.trim() ?? '';
  return name || null;
}

/** GET (or any verb) a binary response, e.g. the backup ZIP. Same errors and 401 / 403 behaviour as `apiFetch`. */
export async function apiDownload(path: string, opts: ApiRequestOptions = {}, fallbackName = 'download'): Promise<DownloadedFile> {
  const res = await perform(path, opts, '*/*');
  const blob = await res.blob();
  return { blob, filename: filenameFromDisposition(res.headers.get('Content-Disposition')) ?? fallbackName, contentType: res.headers.get('Content-Type') ?? blob.type };
}

export const apiGet = <T>(path: string, query?: ApiRequestOptions['query'], signal?: AbortSignal): Promise<T> =>
  apiFetch<T>(path, { ...(query ? { query } : {}), ...(signal ? { signal } : {}) });
