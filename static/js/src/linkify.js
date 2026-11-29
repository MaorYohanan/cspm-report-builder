// ═══════════════════════════════════════════
// Clickable links in READ-ONLY finding text (findings detail pane, HTML / PDF report).
// Pure functions, no DOM, no imports: importable by Node tests.
//
//   linkifyText(text, {mode, lang})  raw text -> HTML string. The text is HTML-escaped FIRST, links are added
//                              around the escaped pieces, so no markup of the finding can get through.
//
// Rules
//  * only http:// and https:// become links (never javascript:, data:, ...); anything else stays plain text
//  * markdown [text](url) -> an anchor with that text (no "text (url)" duplicate); nested parentheses work
//  * a bare URL, and the URL of a technical "Reference: <url>" line, is shown as a short NAME (round 7): "פתיחה ב-Wiz" /
//    "Open in Wiz" (app.wiz.io), "Wiz Threat Center Advisory", "Wiz Blog", "Wiz Docs", "Kubernetes docs", else the hostname
//    (never userinfo / port / path). href = title = the full URL WITHOUT userinfo (user:pw@ is never in an href, title or label;
//    the stored text stays raw). An ambiguous URL (backslash after the host, control chars, characters dropped from the host)
//    only gets the generic name ("קישור" / "link").
//    The stored finding text is unchanged ("Reference: <full url>"); exports (XLSX / CSV / interactive) keep the raw text.
//    Hosts are matched exactly (no lookalikes: evilwiz.io, wiz.io.evil.com, kubernetes.io.evil.com get their hostname).
//  * a ")" "," "." ";" ":" "!" "?" that follows a URL is not part of it; a ")" belongs to the URL only when
//    the URL has a matching "(" (so a URL that ends in "(x)" keeps it, "(see https://a.com)" does not)
//  * the link is its own bidi isolate (dir attribute + unicode-bidi:isolate, inline), class "finding-link"; the Hebrew name is RTL
//    with the Latin word Wiz as an inner LTR isolate
//  * mode 'app' (default): target="_blank" rel="noopener noreferrer"; mode 'report': plain <a href>
// ═══════════════════════════════════════════

var HTML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) { return HTML_ESC[c]; });
}

// A bare URL ends at white space, < > " ` or any non-ASCII character (so Hebrew right next to a URL is not swallowed)
var URL_STOP = /[\s<>"`\u0080-\uFFFF]/;
var VALID_URL = /^https?:\/\/[A-Za-z0-9[]/i;
var TRAILING = '.,;:!?\'*';
var PAIRS = { ')': '(', ']': '[', '}': '{' };

/**
 * End index (exclusive) of the URL whose text is text[s, e): the punctuation that follows a URL in running text is
 * cut off. One pass counts the brackets, then the trimming only adjusts those counts, so the cost is linear in e - s.
 */
function trimmedEnd(text, s, e) {
  var bal = { '(': 0, '[': 0, '{': 0 };                                  // opening minus closing brackets of text[s, e)
  var i, ch;
  for (i = s; i < e; i++) {
    ch = text.charAt(i);
    if (bal[ch] !== undefined) bal[ch]++;
    else if (PAIRS[ch]) bal[PAIRS[ch]]--;
  }
  while (e > s) {
    ch = text.charAt(e - 1);
    if (TRAILING.indexOf(ch) > -1) { e--; continue; }
    if (PAIRS[ch] && bal[PAIRS[ch]] < 0) { bal[PAIRS[ch]]++; e--; continue; }   // a ")" with no matching "("
    break;
  }
  return e;
}

/** Cut the punctuation that follows a URL in running text off the end of `u`. */
export function trimUrlEnd(u) {
  return u.slice(0, trimmedEnd(u, 0, u.length));
}

/**
 * End index (exclusive) of the bare URL whose "http(s)://" starts at s and ends at `afterScheme`, or -1 when it is not
 * a link ("xhttps://" inside a word, nothing usable after the scheme). The first character after the scheme is checked
 * BEFORE scanning: trimming can never remove it, so a candidate that passes is always a link, and a hostile text
 * (thousands of "http://-") is rejected in O(1) per candidate instead of re-scanning to the end each time.
 */
function bareUrlEnd(text, s, afterScheme) {
  if (s > 0 && /[A-Za-z0-9]/.test(text.charAt(s - 1))) return -1;        // "xhttps://": part of a word
  if (!/[A-Za-z0-9[]/.test(text.charAt(afterScheme))) return -1;
  var e = afterScheme + 1;
  while (e < text.length && !URL_STOP.test(text.charAt(e))) e++;
  return trimmedEnd(text, s, e);
}

/** [{start, end, url}] for every bare http(s) URL in `text` (end is exclusive). */
function scanBare(text) {
  var out = [];
  var re = /https?:\/\//gi;
  var m;
  while ((m = re.exec(text))) {
    var s = m.index;
    var e = bareUrlEnd(text, s, s + m[0].length);
    if (e < 0) continue;
    out.push({ start: s, end: e, url: text.slice(s, e) });
    re.lastIndex = e;
  }
  return out;
}

/** The http(s) URLs of a text (same rules as the links), for de-duplication. */
export function findUrls(text) {
  return scanBare(String(text == null ? '' : text)).map(function(h) { return h.url; });
}

/** Same URL written twice: scheme / host case and a trailing "/" do not matter. */
export function normalizeUrl(u) {
  var m = /^(https?:\/\/[^/?#]*)([\s\S]*)$/i.exec(String(u == null ? '' : u).trim());
  return (m ? m[1].toLowerCase() + m[2] : String(u)).replace(/\/+$/, '');
}

// A markdown target may contain anything but white space (quotes, "<", ">", non-ASCII ...), and it ends at the ")" that
// balances its "(". Walking from every "[" to the end of the text is quadratic on hostile input, so two things are
// computed ONCE per linkifyText call and shared by all candidates (ctx): the first white space at/after a position
// (cached; the candidates only move forward), and for every position the first later position where the running
// "(" minus ")" balance drops below its value there (= the balancing ")"), found with one stack pass.
function nextSpace(ctx, text, from) {
  if (ctx.ws === undefined || from < ctx.wsFrom || from > ctx.ws) {
    var re = /\s/g;
    re.lastIndex = from;
    var m = re.exec(text);
    ctx.wsFrom = from;
    ctx.ws = m ? m.index : Infinity;
  }
  return ctx.ws;
}

function closeIndex(ctx, text) {
  if (ctx.close) return ctx.close;
  var n = text.length;
  var bal = new Int32Array(n + 1);                                       // bal[k] = "(" minus ")" in text[0, k)
  var k, c;
  for (k = 0; k < n; k++) {
    c = text.charAt(k);
    bal[k + 1] = bal[k] + (c === '(' ? 1 : c === ')' ? -1 : 0);
  }
  var next = new Int32Array(n + 1).fill(-1);                             // next[k] = first m > k with bal[m] < bal[k]
  var stack = new Int32Array(n + 1);
  var top = 0;
  for (k = 0; k <= n; k++) {
    while (top > 0 && bal[stack[top - 1]] > bal[k]) next[stack[--top]] = k;
    stack[top++] = k;
  }
  return (ctx.close = next);
}

// "[text](http...)": returns {end, text, url} (end exclusive) or null. The closing ")" is the one that balances the "(".
function markdownLinkAt(text, i, ctx) {
  var close = i + 1;
  while (close < text.length && text.charAt(close) !== ']' && text.charAt(close) !== '[' && text.charAt(close) !== '\n') close++;
  if (text.charAt(close) !== ']' || text.charAt(close + 1) !== '(') return null;
  var start = close + 2;
  if (!VALID_URL.test(text.slice(start, start + 9))) return null;
  var m = closeIndex(ctx, text)[start];                                  // balance drops below its start value at m ...
  if (m < 0) return null;                                                // ... never: no balancing ")"
  var j = m - 1;                                                         // ... so text[j] is the balancing ")"
  if (nextSpace(ctx, text, start) < j) return null;                      // white space before it ends the target
  return { end: j + 1, text: text.slice(i + 1, close), url: text.slice(start, j) };
}

// ── link labels (round 7): the printed / shown text of a bare URL is a short NAME, the full URL stays in href + title ──
// Authority = everything up to the first / ? # or backslash (a backslash ends it, exactly as a browser reads the URL, so the
// host used for the label is the host the link really opens). userinfo = up to the LAST "@" of the authority.
var URL_PARTS = /^(https?:\/\/)([^\/?#\\]*)([\s\S]*)$/i;

/** {host, rest, safeUrl}: lower-case hostname only (no userinfo, port, trailing dot), the part after the authority, and the URL without userinfo. */
function parseUrl(url) {
  var m = URL_PARTS.exec(url);
  if (!m) return { host: '', rest: '', safeUrl: url, ambiguous: true };
  var auth = m[2];
  // A backslash right after the authority, or a control character / white space in it, is read differently by different
  // parsers ("https://app.wiz.io\@evil.com"): such a URL only ever gets the generic label.
  var ambiguous = m[3].charAt(0) === '\\' || /[\x00-\x20\x7F-\x9F]/.test(auth);
  var hostport = auth.slice(auth.lastIndexOf('@') + 1);                  // lastIndexOf = -1 -> the whole authority
  var host = hostport.charAt(0) === '[' ? hostport.slice(0, hostport.indexOf(']') + 1 || hostport.length) : hostport.replace(/:\d*$/, '');
  host = host.toLowerCase();
  var hl = host.length;                                                  // trailing dots, by hand (/\.+$/ is quadratic on "a......b")
  while (hl > 0 && host.charAt(hl - 1) === '.') hl--;
  host = host.slice(0, hl);
  if (/[^\x21-\x7E]/.test(host) && typeof URL === 'function') {          // non-ASCII (only possible via a markdown target): punycode
    try { host = new URL('http://' + host).hostname; } catch (err) { host = ''; }
  }
  var clean = host.replace(/[^a-z0-9.\-_\[\]:]/g, '');
  if (clean !== host) ambiguous = true;                                  // characters were deleted: the label host would be a made-up one
  if (clean.charAt(0) !== '[' && clean.indexOf(':') > -1) ambiguous = true;   // a ":" outside an IPv6 literal is not a port
  return { host: clean, rest: m[3], safeUrl: m[1] + hostport + m[3], ambiguous: ambiguous };
}

function pathIs(rest, prefix) {                                          // rest starts with prefix as a whole path segment
  var r = rest.toLowerCase();
  if (r.indexOf(prefix) !== 0) return false;
  var c = r.charAt(prefix.length);
  return c === '' || c === '/' || c === '?' || c === '#';
}

function isWizHost(host) { return host === 'wiz.io' || (host.length > 7 && host.slice(-7) === '.wiz.io'); }

var NAME_HE_OPEN = 'פתיחה ב-<bdi dir="ltr">Wiz</bdi>';                    // Hebrew text, the Latin word its own LTR isolate

/** {html, rtl}: the label of a bare URL. Host checks are exact / anchored: evilwiz.io, wiz.io.evil.com get their own hostname. */
function labelFor(parsed, lang) {
  var he = lang !== 'en';
  var host = parsed.host;
  var rest = parsed.rest;
  if (parsed.ambiguous) return he ? { html: 'קישור', rtl: true } : { html: 'link', rtl: false };   // never a Wiz / Kubernetes name, never a mangled host
  if (isWizHost(host) && pathIs(rest, '/boards/threat-center')) return { html: 'Wiz Threat Center Advisory', rtl: false };
  if (host === 'app.wiz.io') return he ? { html: NAME_HE_OPEN, rtl: true } : { html: 'Open in Wiz', rtl: false };
  if ((host === 'wiz.io' || host === 'www.wiz.io') && pathIs(rest, '/blog')) return { html: 'Wiz Blog', rtl: false };
  if (host === 'docs.wiz.io') return { html: 'Wiz Docs', rtl: false };
  if (host === 'kubernetes.io' || host === 'www.kubernetes.io') return { html: 'Kubernetes docs', rtl: false };
  if (host) return { html: esc(host), rtl: false };
  return he ? { html: 'קישור', rtl: true } : { html: 'link', rtl: false };
}

/**
 * <a> for `url` (always the userinfo-free URL, parsed.safeUrl). innerHtml is the (already escaped) visible content; rtl the
 * direction of that content. href and title are both `url`: credentials of a pasted URL are in neither.
 */
function anchor(url, innerHtml, rtl, app) {
  if (!/^https?:\/\//i.test(url)) return innerHtml;                      // defence in depth: never emit another scheme
  return '<a class="finding-link" href="' + esc(url) + '" title="' + esc(url) + '"' +
    (app ? ' target="_blank" rel="noopener noreferrer"' : '') +
    ' dir="' + (rtl ? 'rtl' : 'ltr') + '" style="unicode-bidi:isolate">' + innerHtml + '</a>';
}

/**
 * HTML for a piece of finding text with its links. opts.mode: 'app' (default) or 'report'; opts.lang: 'he' (default) or 'en',
 * the language of the link NAMES. Only links are interpreted here: other markdown (bold, code) is the caller's business.
 */
export function linkifyText(text, opts) {
  text = text == null ? '' : String(text);
  var app = !opts || opts.mode !== 'report';
  var lang = opts && opts.lang === 'en' ? 'en' : 'he';
  var out = '';
  var done = 0;                                                          // text before this index is already in `out`
  var ctx = {};                                                          // shared scan state of markdownLinkAt
  var re = /\[|https?:\/\//gi;
  var m, parsed, label;
  while ((m = re.exec(text))) {
    var s = m.index;
    if (m[0] === '[') {
      var md = markdownLinkAt(text, s, ctx);
      if (!md) continue;
      parsed = parseUrl(md.url);
      if (md.text) out += esc(text.slice(done, s)) + anchor(parsed.safeUrl, esc(md.text), /[֐-׿]/.test(md.text), app);
      else { label = labelFor(parsed, lang); out += esc(text.slice(done, s)) + anchor(parsed.safeUrl, label.html, label.rtl, app); }
      done = re.lastIndex = md.end;
    } else {
      if (s < done) continue;
      var e = bareUrlEnd(text, s, s + m[0].length);
      if (e < 0) continue;
      var url = text.slice(s, e);
      parsed = parseUrl(url);
      label = labelFor(parsed, lang);
      out += esc(text.slice(done, s)) + anchor(parsed.safeUrl, label.html, label.rtl, app);
      done = re.lastIndex = e;
    }
  }
  return out + esc(text.slice(done));
}
