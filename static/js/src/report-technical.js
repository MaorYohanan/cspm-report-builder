// ═══════════════════════════════════════════
// Technical-details list of a finding in the HTML / PDF report (pure functions, no DOM: importable by Node tests).
//
//  * the "Reference:" line(s) are NEVER cut by the 12-item cap: the first 12 other lines are shown, then the
//    "... ועוד N פריטים נוספים" note, then every Reference line (they are always the last lines of a finding)
//  * wherever the report says "see the full details", it shows the finding's Reference URL as a link:
//    the Wiz portal link (app.wiz.io/findings/..., app.wiz.io/p/<project>/findings/... or the filtered app.wiz.io/issues?... view) when there is one, else the last Reference URL;
//    only a finding without any Reference URL keeps the old wording "(לפירוט המלא יש להתחבר ל WIZ)"
//  * a long legacy resource blob (> 300 chars, comma separated) is cut at a ", " boundary; the item's own
//    "ועוד N..." plus the names the cut hides are written as "ועוד M...". An item that holds a URL is never cut.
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
 * app.wiz.io/issues?... (the shapes wiz-reference.js builds). The ONE definition: the "full details" note below and
 * resource-cap.js (replacing the previous Wiz Reference line on a re-import) both use it.
 */
export function isWizPortalUrl(u) {
  return /^https?:\/\/app\.wiz\.io\/(?:p\/[^/]+\/)?(?:findings\/|issues(?:[?#\/]|$))/i.test(String(u == null ? '' : u).trim());
}

/** The URL the "full details" notes point to (Wiz portal link first, else the last Reference URL), or ''. */
export function detailsUrlOf(technical) {
  var urls = (technical || []).filter(isReferenceLine).map(function(l) { return findUrls(String(l))[0]; }).filter(Boolean);
  var wiz = urls.filter(isWizPortalUrl);
  return wiz.length ? wiz[wiz.length - 1] : (urls[urls.length - 1] || '');
}

/** "(לפירוט המלא: <link>)" or, without a Reference URL, the old wording. */
export function fullDetailsHtml(technical) {
  var url = detailsUrlOf(technical);
  return url ? '(לפירוט המלא: ' + linkifyText(url, { mode: 'report' }) + ')' : OLD_FULL_DETAILS;
}

/**
 * <ul> (or opts.empty when there are no items) for a finding's technical details.
 * opts.strip(text): the caller's markdown stripper that keeps [text](url) links; opts.liDir(text): dir attribute of an <li>.
 */
export function technicalListHtml(technical, opts) {
  opts = opts || {};
  var items = technical || [];
  if (!items.length) return opts.empty || '';
  var strip = opts.strip || function(s) { return s; };
  var liDir = opts.liDir || function() { return ''; };
  var refs = items.filter(isReferenceLine);
  var others = items.filter(function(i) { return !isReferenceLine(i); });
  var details = fullDetailsHtml(items);

  function itemHtml(item) {
    var plain = strip(String(item));
    var html;
    if (plain.length <= TECH_TEXT_CAP || plain.indexOf(', ') === -1 || findUrls(plain).length) {
      html = linkifyText(plain, { mode: 'report' });
    } else {
      var cutoff = plain.lastIndexOf(', ', TECH_TEXT_CAP - 1);
      if (cutoff <= 0) {
        html = linkifyText(plain, { mode: 'report' });
      } else {
        var more = 0;
        var tail = plain.slice(cutoff + 2).replace(/[\s,]*ועוד\s+(\d+)\.*\s*$/, function(_, n) { more = parseInt(n, 10); return ''; });
        more += tail.split(', ').filter(Boolean).length;
        html = linkifyText(plain.slice(0, cutoff), { mode: 'report' }) + ' ועוד ' + more + '... ' + details;
      }
    }
    return '<li ' + liDir(plain) + '>' + html + '</li>';
  }

  return '<ul>' + others.slice(0, TECH_ITEM_CAP).map(itemHtml).join('') +
    (others.length > TECH_ITEM_CAP
      ? '<li class="muted" dir="rtl">... ועוד ' + (others.length - TECH_ITEM_CAP) + ' פריטים נוספים ' + details + '</li>' : '') +
    refs.map(itemHtml).join('') + '</ul>';
}
