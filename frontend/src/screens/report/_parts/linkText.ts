/**
 * Clickable links in READ-ONLY finding text (parity gap A14), a port of static/js/src/linkify.js (same rules, React nodes
 * instead of an HTML string, so nothing is ever injected as markup):
 *  - only http:// and https:// become links (never javascript:, data:, ...);
 *  - markdown `[text](url)` shows `text` (nested parentheses in the URL work);
 *  - a bare URL is shown as a short NAME (Open in Wiz, Wiz Docs, Kubernetes docs, else the hostname, never userinfo/port/path);
 *    href = the URL without userinfo; an ambiguous URL only gets the generic name;
 *  - punctuation that follows a URL in running text is not part of it; a ")" belongs to the URL only when it has a matching "(".
 * Project rule: references live in the technical details only, so the description / impact / recommendations / non-Reference
 * technical lines are linkified here but never get a link ADDED to them.
 */
export type LinkSegment = { type: 'text'; text: string } | { type: 'link'; url: string; label: string; named: boolean; ambiguous: boolean; host: string };

const URL_STOP = /[\s<>"`\u0080-￿]/;
const VALID_URL = /^https?:\/\/[A-Za-z0-9[]/i;
const TRAILING = ".,;:!?'*";
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

function trimmedEnd(text: string, s: number, end: number): number {
  const bal: Record<string, number> = { '(': 0, '[': 0, '{': 0 };
  for (let i = s; i < end; i++) {
    const ch = text.charAt(i);
    if (ch in bal) bal[ch] = (bal[ch] ?? 0) + 1;
    else if (PAIRS[ch]) bal[PAIRS[ch] as string] = (bal[PAIRS[ch] as string] ?? 0) - 1;
  }
  let e = end;
  while (e > s) {
    const ch = text.charAt(e - 1);
    if (TRAILING.includes(ch)) {
      e--;
      continue;
    }
    const open = PAIRS[ch];
    if (open && (bal[open] ?? 0) < 0) {
      bal[open] = (bal[open] ?? 0) + 1;
      e--;
      continue;
    }
    break;
  }
  return e;
}

/** End (exclusive) of the bare URL whose scheme starts at `s`, or -1 when it is not a link ("xhttps://" inside a word). */
function bareUrlEnd(text: string, s: number, afterScheme: number): number {
  if (s > 0 && /[A-Za-z0-9]/.test(text.charAt(s - 1))) return -1;
  if (!/[A-Za-z0-9[]/.test(text.charAt(afterScheme))) return -1;
  let e = afterScheme + 1;
  while (e < text.length && !URL_STOP.test(text.charAt(e))) e++;
  return trimmedEnd(text, s, e);
}

/** `[text](http...)` at `i`: end (exclusive), text and url, or null. The closing ")" is the one that balances the "(". */
function markdownLinkAt(text: string, i: number): { end: number; text: string; url: string } | null {
  let close = i + 1;
  while (close < text.length && text[close] !== ']' && text[close] !== '[' && text[close] !== '\n') close++;
  if (text[close] !== ']' || text[close + 1] !== '(') return null;
  const start = close + 2;
  if (!VALID_URL.test(text.slice(start, start + 9))) return null;
  let depth = 1;
  let j = start;
  for (; j < text.length; j++) {
    const ch = text.charAt(j);
    if (/\s/.test(ch)) return null;
    if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) break;
  }
  if (depth !== 0) return null;
  return { end: j + 1, text: text.slice(i + 1, close), url: text.slice(start, j) };
}

const URL_PARTS = /^(https?:\/\/)([^/?#\\]*)([\s\S]*)$/i;

function parseUrl(url: string): { host: string; rest: string; safeUrl: string; ambiguous: boolean } {
  const m = URL_PARTS.exec(url);
  if (!m) return { host: '', rest: '', safeUrl: url, ambiguous: true };
  const auth = m[2] ?? '';
  const rest = m[3] ?? '';
  let ambiguous = rest.charAt(0) === '\\' || /[\s\p{Cc}]/u.test(auth);
  const hostport = auth.slice(auth.lastIndexOf('@') + 1);
  let host = hostport.startsWith('[') ? hostport.slice(0, hostport.indexOf(']') + 1 || hostport.length) : hostport.replace(/:\d*$/, '');
  host = host.toLowerCase();
  let hl = host.length;
  while (hl > 0 && host.charAt(hl - 1) === '.') hl--;
  host = host.slice(0, hl);
  if (/[^\x21-\x7E]/.test(host)) {
    try {
      host = new URL(`http://${host}`).hostname;
    } catch {
      host = '';
    }
  }
  const clean = host.replace(/[^a-z0-9.\-_[\]:]/g, '');
  if (clean !== host) ambiguous = true;
  if (!clean.startsWith('[') && clean.includes(':')) ambiguous = true;
  return { host: clean, rest, safeUrl: `${m[1]}${hostport}${rest}`, ambiguous };
}

const pathIs = (rest: string, prefix: string): boolean => {
  const r = rest.toLowerCase();
  if (!r.startsWith(prefix)) return false;
  const c = r.charAt(prefix.length);
  return c === '' || c === '/' || c === '?' || c === '#';
};
const isWizHost = (host: string): boolean => host === 'wiz.io' || (host.length > 7 && host.endsWith('.wiz.io'));

/** Short name of a bare URL (exact host matches, so evilwiz.io and wiz.io.evil.com get their own hostname). */
export function linkName(url: string, lang: 'he' | 'en'): string {
  const p = parseUrl(url);
  if (p.ambiguous) return lang === 'en' ? 'link' : 'קישור';
  if (isWizHost(p.host) && pathIs(p.rest, '/boards/threat-center')) return 'Wiz Threat Center Advisory';
  if (p.host === 'app.wiz.io') return lang === 'en' ? 'Open in Wiz' : 'פתיחה ב-Wiz';
  if ((p.host === 'wiz.io' || p.host === 'www.wiz.io') && pathIs(p.rest, '/blog')) return 'Wiz Blog';
  if (p.host === 'docs.wiz.io') return 'Wiz Docs';
  if (p.host === 'kubernetes.io' || p.host === 'www.kubernetes.io') return 'Kubernetes docs';
  if (p.host) return p.host;
  return lang === 'en' ? 'link' : 'קישור';
}

/** Text -> segments (plain text and links). */
export function linkSegments(input: string | null | undefined, lang: 'he' | 'en' = 'he'): LinkSegment[] {
  const text = input == null ? '' : String(input);
  const out: LinkSegment[] = [];
  let done = 0;
  const pushText = (to: number) => {
    if (to > done) out.push({ type: 'text', text: text.slice(done, to) });
  };
  const re = /\[|https?:\/\//gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const s = m.index;
    if (m[0] === '[') {
      const md = markdownLinkAt(text, s);
      if (!md) continue;
      const parsed = parseUrl(md.url);
      pushText(s);
      out.push({ type: 'link', url: parsed.safeUrl, label: md.text || linkName(md.url, lang), named: !!md.text, ambiguous: parsed.ambiguous, host: parsed.host });
      done = re.lastIndex = md.end;
    } else {
      if (s < done) continue;
      const e = bareUrlEnd(text, s, s + m[0].length);
      if (e < 0) continue;
      const url = text.slice(s, e);
      const parsed = parseUrl(url);
      pushText(s);
      out.push({ type: 'link', url: parsed.safeUrl, label: linkName(url, lang), named: false, ambiguous: parsed.ambiguous, host: parsed.host });
      done = re.lastIndex = e;
    }
  }
  pushText(text.length);
  return out;
}
