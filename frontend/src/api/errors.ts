/**
 * The ONE error type of the API layer. The SPA never contains Hebrew strings: the server sends Hebrew sentences today, so
 * screens map `kind` (and `code`) to i18n keys (`errorMessages.ts`) and show `message` only in developer tooling.
 */
export type ApiErrorKind =
  /** 401: no (or an expired) session. The client has already started the full-page navigation to /auth/login. */
  | 'unauthorized'
  /** 403: role too low (roles are re-read from the DB on every request, so the session query is invalidated). */
  | 'forbidden'
  | 'notFound'
  /** 409: `draft_exists`, "published version cannot be deleted", "scan running", duplicate product name ... see `code`. */
  | 'conflict'
  /** 400: a field or request problem; `field` is set when the server message names one. */
  | 'validation'
  /** 429: 30 mutating requests / 60 s / IP (app.py), or the 2000-entry memory cap. Retryable after a pause. */
  | 'rateLimit'
  /** 413: global 50 MB cap (Flask answers with an HTML page, not JSON). */
  | 'tooLarge'
  /** 501: Wiz (or AI) is not configured on the server. */
  | 'notConfigured'
  /** fetch() itself failed: offline, DNS, proxy, aborted by the browser. */
  | 'network'
  /** 5xx. */
  | 'server'
  | 'unknown';

export interface ApiErrorInit {
  status: number;
  kind: ApiErrorKind;
  message: string;
  /** Machine code: the server sends one for `draft_exists` and `duplicate` (`{error: "draft_exists", message: "<Hebrew>"}`); the governance / admin endpoints add more (api/serverErrors.ts). */
  code?: string;
  /** Product / request field named by a 400 message (`name: must be ...`, `Missing required field: owner`). */
  field?: string;
  body?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly kind: ApiErrorKind;
  readonly code: string | undefined;
  readonly field: string | undefined;
  readonly body: unknown;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.kind = init.kind;
    this.code = init.code;
    this.field = init.field;
    this.body = init.body;
  }

  /** Worth retrying by the user (button) or automatically for a GET: transient conditions only. */
  get retryable(): boolean {
    return this.kind === 'network' || this.kind === 'server' || this.kind === 'rateLimit';
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;

export function kindOfStatus(status: number): ApiErrorKind {
  if (status === 0) return 'network';
  if (status === 400) return 'validation';
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'notFound';
  if (status === 409) return 'conflict';
  if (status === 413) return 'tooLarge';
  if (status === 429) return 'rateLimit';
  if (status === 501) return 'notConfigured';
  if (status >= 500) return 'server';
  return 'unknown';
}
