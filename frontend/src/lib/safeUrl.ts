/** Security audit FE-3 / L15: only `http(s)://` URLs may become a clickable `href`. `javascript:`, `data:`, `vbscript:`, `file:` and relative values stay plain text. */
const HTTP_URL = /^https?:\/\/\S/i;

export function isHttpUrl(value: unknown): value is string {
  return typeof value === 'string' && HTTP_URL.test(value.trim());
}

/** The trimmed URL when it is an `http(s)://` one, else `null`. */
export function safeHttpUrl(value: unknown): string | null {
  return isHttpUrl(value) ? value.trim() : null;
}
