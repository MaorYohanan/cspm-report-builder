// ═══════════════════════════════════════════
// Clickable links in READ-ONLY finding text (findings detail pane, HTML / PDF report).
// Pure functions, no DOM, no imports: importable by Node tests.
//
//   linkifyText(text, {mode})  raw text -> HTML string. The text is HTML-escaped FIRST, links are added
//                              around the escaped pieces, so no markup of the finding can get through.
//
// Rules
//  * only http:// and https:// become links (never javascript:, data:, ...); anything else stays plain text
//  * markdown [text](url) -> an anchor with that text (no "text (url)" duplicate); nested parentheses work
//  * a bare URL, and the URL of a technical "Reference: <url>" line, is printed in full as the link text
//  * a ")" "," "." ";" ":" "!" "?" that follows a URL is not part of it; a ")" belongs to the URL only when
//    the URL has a matching "(" (so a URL that ends in "(x)" keeps it, "(see https://a.com)" does not)
//  * the URL is LTR inside RTL text: dir attribute + unicode-bidi:isolate (inline), class "finding-link"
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

function anchor(url, innerHtml, text, app) {
  if (!/^https?:\/\//i.test(url)) return innerHtml;                      // defence in depth: never emit another scheme
  var dir = /[\u0590-\u05FF]/.test(text) ? 'rtl' : 'ltr';
  return '<a class="finding-link" href="' + esc(url) + '"' + (app ? ' target="_blank" rel="noopener noreferrer"' : '') +
    ' dir="' + dir + '" style="unicode-bidi:isolate">' + innerHtml + '</a>';
}

/**
 * HTML for a piece of finding text with its links. opts.mode: 'app' (default) or 'report'.
 * Only links are interpreted here: other markdown (bold, code) is the caller's business.
 */
export function linkifyText(text, opts) {
  text = text == null ? '' : String(text);
  var app = !opts || opts.mode !== 'report';
  var out = '';
  var done = 0;                                                          // text before this index is already in `out`
  var ctx = {};                                                          // shared scan state of markdownLinkAt
  var re = /\[|https?:\/\//gi;
  var m;
  while ((m = re.exec(text))) {
    var s = m.index;
    if (m[0] === '[') {
      var md = markdownLinkAt(text, s, ctx);
      if (!md) continue;
      out += esc(text.slice(done, s)) + anchor(md.url, esc(md.text || md.url), md.text || md.url, app);
      done = re.lastIndex = md.end;
    } else {
      if (s < done) continue;
      var e = bareUrlEnd(text, s, s + m[0].length);
      if (e < 0) continue;
      var url = text.slice(s, e);
      out += esc(text.slice(done, s)) + anchor(url, esc(url), url, app);
      done = re.lastIndex = e;
    }
  }
  return out + esc(text.slice(done));
}
