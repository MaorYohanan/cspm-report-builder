// ═══════════════════════════════════════════
// Technical-details list of a finding in the HTML / PDF report (pure functions, no DOM: importable by Node tests).
//
//  * the "Reference:" line(s) are NEVER cut by the 12-item cap: the first 12 other lines are shown, then the
//    "... ועוד N פריטים נוספים" note, then every Reference line (they are always the last lines of a finding)
//  * a URL is printed ONCE per finding: the "full details" notes (the 12-item cap note and the cut-list note of a long
//    resource blob) never repeat the Reference URL, they only point to the Reference line that carries the single link:
//    "(לפירוט המלא: ראו שורת Reference)". A finding without any Reference URL keeps the old wording
//    "(לפירוט המלא יש להתחבר ל WIZ)"
//  * a long legacy resource blob (> 300 chars, comma separated) is cut at a ", " boundary; the item's own
//    "ועוד N..." plus the names the cut hides are written as "ועוד M...". An item that holds a URL is never cut.
//  * (round 7) a URL is shown as a short link NAME (linkify.js), so a Reference line is always short: the round-6
//    "long-ref" class (a long Reference <li> allowed to break across pages) was removed
//  * opts.lang ('he' default / 'en'): the report language, for the link names and the notes
// ═══════════════════════════════════════════
import { linkifyText, findUrls } from './linkify.js';

export var TECH_ITEM_CAP = 12;
export var TECH_TEXT_CAP = 300;
export var OLD_FULL_DETAILS = '(לפירוט המלא יש להתחבר ל WIZ)';

export function isReferenceLine(item) {
  return /^\s*Reference\s*:/i.test(String(item));
}

/**
 * A Wiz portal link: app.wiz.io/findings/..., app.wiz.io/p/<project>/findings/... or the filtered issues view
 * app.wiz.io/issues?... (the shapes wiz-reference.js builds). The ONE definition, used by resource-cap.js (replacing the
 * previous Wiz Reference line on a re-import).
 */
export function isWizPortalUrl(u) {
  return /^https?:\/\/app\.wiz\.io\/(?:p\/[^/]+\/)?(?:findings\/|issues(?:[?#\/]|$))/i.test(String(u == null ? '' : u).trim());
}

/** True when the technical list has a "Reference:" line that holds an http(s) URL (the one place a URL is printed). */
export function hasReferenceUrl(technical) {
  return (technical || []).some(function(l) { return isReferenceLine(l) && findUrls(String(l)).length > 0; });
}

/**
 * The note that says where the full details are. With a Reference URL in the finding it only POINTS to the Reference
 * line (the URL itself is never repeated in a note); without one, the old wording. The pointer mixes Hebrew with the
 * Latin word Reference and sits in parentheses, so the whole note is an RTL isolate and the Latin word its own
 * LTR isolate: the parentheses keep their orientation inside LTR list items and next to the "ועוד N..." text.
 */
export var REFERENCE_POINTER = '<span dir="rtl" style="unicode-bidi:isolate;white-space:nowrap">(לפירוט המלא: ראו שורת <bdi dir="ltr">Reference</bdi>)</span>';
export var REFERENCE_POINTER_EN = '<span dir="ltr" style="unicode-bidi:isolate;white-space:nowrap">(full details: see the <bdi dir="ltr">Reference</bdi> line)</span>';
export var OLD_FULL_DETAILS_EN = '(for full details, log in to WIZ)';

/** The "full details" note of the cap / cut notes. lang: 'he' (default) or 'en' (the report language). */
export function fullDetailsHtml(technical, lang) {
  var en = lang === 'en';
  return hasReferenceUrl(technical) ? (en ? REFERENCE_POINTER_EN : REFERENCE_POINTER) : (en ? OLD_FULL_DETAILS_EN : OLD_FULL_DETAILS);
}

/**
 * <ul> (or opts.empty when there are no items) for a finding's technical details.
 * opts.strip(text): the caller's markdown stripper that keeps [text](url) links; opts.liDir(text): dir attribute of an <li>;
 * opts.lang: 'he' (default) or 'en'.
 */
export function technicalListHtml(technical, opts) {
  opts = opts || {};
  var items = technical || [];
  if (!items.length) return opts.empty || '';
  var strip = opts.strip || function(s) { return s; };
  var liDir = opts.liDir || function() { return ''; };
  var refs = items.filter(isReferenceLine);
  var others = items.filter(function(i) { return !isReferenceLine(i); });
  var lang = opts.lang === 'en' ? 'en' : 'he';                           // report language: link names, notes
  var en = lang === 'en';
  var lopts = { mode: 'report', lang: lang };
  var details = fullDetailsHtml(items, lang);

  function itemHtml(item) {
    var plain = strip(String(item));
    var html;
    if (plain.length <= TECH_TEXT_CAP || plain.indexOf(', ') === -1 || findUrls(plain).length) {
      html = linkifyText(plain, lopts);
    } else {
      var cutoff = plain.lastIndexOf(', ', TECH_TEXT_CAP - 1);
      if (cutoff <= 0) {
        html = linkifyText(plain, lopts);
      } else {
        var more = 0;
        var tail = plain.slice(cutoff + 2).replace(/[\s,]*ועוד\s+(\d+)\.*\s*$/, function(_, n) { more = parseInt(n, 10); return ''; });
        more += tail.split(', ').filter(Boolean).length;
        html = linkifyText(plain.slice(0, cutoff), lopts) + (en ? ' and ' + more + ' more... ' : ' ועוד ' + more + '... ') + details;
      }
    }
    return '<li ' + liDir(plain) + '>' + html + '</li>';
  }

  return '<ul>' + others.slice(0, TECH_ITEM_CAP).map(itemHtml).join('') +
    (others.length > TECH_ITEM_CAP
      ? (en ? '<li class="muted" dir="ltr">... and ' + (others.length - TECH_ITEM_CAP) + ' more items ' + details + '</li>'
            : '<li class="muted" dir="rtl">... ועוד ' + (others.length - TECH_ITEM_CAP) + ' פריטים נוספים ' + details + '</li>') : '') +
    refs.map(itemHtml).join('') + '</ul>';
}
