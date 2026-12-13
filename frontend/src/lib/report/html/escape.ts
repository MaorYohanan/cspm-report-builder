/**
 * Text helpers of the report HTML builder: a VERBATIM port of the legacy helpers (byte-identical output is the contract of this folder,
 * see `__fixtures__/README.md`). No refactoring, no normalisation of quirks.
 *
 *   escapeHtml, isValidDataUrl, sanitizeDataUrl   static/js/src/core.js:5-24  (core.js itself touches the DOM at load: ported, not imported)
 *   splitLines                                    static/js/src/findings.js:831
 *   linesToListHtml                               static/js/src/findings.js:2737
 *   stripMarkdown                                 static/js/src/findings.js:2901
 */

/** HTML escaping of TEXT nodes: `&`, `<` and `>` only (NOT quotes: the legacy builder never put an escaped value inside a quoted attribute). */
export function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return '';
  if (typeof str !== 'string') str = String(str);
  return (str as string)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * HTML escaping of an ATTRIBUTE value (security audit FE-2): `&`, `<`, `>`, `"` and `'`. `escapeHtml` leaves quotes alone (legacy byte contract),
 * so it must never be used for a value that lands inside a quoted attribute; this one is safe in both quote styles. For every value the builder puts
 * in an attribute today (validated data URLs, `\w-` anchor ids) the result equals the input, so the output bytes do not change.
 */
export function escapeAttr(str: unknown): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Only image data URLs (png, jpg, jpeg, gif, webp, svg) with a base64 payload are allowed into the report. */
export function isValidDataUrl(url: unknown): boolean {
  if (!url || typeof url !== 'string') return false;
  // Only allow image data URLs (png, jpg, jpeg, gif, webp, svg)
  const validImagePattern = /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*$/;
  return validImagePattern.test(url);
}

export function sanitizeDataUrl(url: unknown): string {
  return isValidDataUrl(url) ? (url as string) : '';
}

/** Lines of a multi-line text: a literal `\n` sequence is a line break too, CRLF is LF, every line is trimmed, blank lines are dropped. */
export function splitLines(value: unknown): string[] {
  const s = ((value || '') as { toString(): string }).toString()
    .replace(/\\n/g, '\n')     // a literal "\n" becomes a line break
    .replace(/\r\n/g, '\n');  // Windows newlines
  return s.split('\n').map((l) => l.trim()).filter(Boolean);
}

export function linesToListHtml(text: unknown): string {
  const lines = splitLines(text);
  if (!lines.length) return '';
  return '<ul>' + lines.map((l) => '<li>' + escapeHtml(l) + '</li>').join('') + '</ul>';
}

// Strips common Markdown syntax from a string, producing plain text safe
// for escapeHtml() and PDF rendering.  No HTML tags are emitted — only
// plain characters — so this must run BEFORE escapeHtml().
// keepLinks: leave [text](url) for linkifyText() (the clickable read-only renders); otherwise → "text (url)".
export function stripMarkdown(text: string, keepLinks?: boolean): string;
export function stripMarkdown(text: unknown, keepLinks?: boolean): unknown;
export function stripMarkdown(text: unknown, keepLinks?: boolean): unknown {
  if (typeof text !== 'string') return text;
  return (keepLinks ? text : text
    // [link text](url) → link text (url)
    .replace(/\[([^\]]*)\]\(([^)]*)\)/g, function (_, linkText: string, url: string) { return linkText + ' (' + url + ')'; }))
    // **bold** → bold (process before single * to avoid partial match)
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    // *italic* → italic
    .replace(/\*([^*]+)\*/g, '$1')
    // `code` → code (strip backticks)
    .replace(/`([^`]+)`/g, '$1');
}
