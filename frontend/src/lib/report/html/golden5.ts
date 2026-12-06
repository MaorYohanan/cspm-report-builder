/**
 * The "Golden 5" chapter (the five most significant findings): a VERBATIM port of static/js/src/export.js:676-760 (`buildGolden5Html` and the two
 * regex injections of the PDF and ZIP click handlers). The builder itself never produces it: the legacy handlers inject it into the finished HTML, and
 * only for the PDF and the ZIP (never the preview, the HTML download or the version PDF).
 *
 *   selectGolden5(findings)   the ONE selector: no active exception, severity weight descending (stable, unknown severity last), the first five.
 *                             Review and Export use it for their lists, so what they show is what the PDF prints by construction.
 *   golden5Cards(findings)    the printed texts per card (title cut at 80 + "…", impact at 200, the first usable recommendation at 150), UNescaped.
 *   buildGolden5Html(...)     the `<section id="golden5">` chapter ('' when there is nothing to pick).
 *   injectGolden5(html, ...)  the two `String.replace` calls with REPLACER FUNCTIONS (a replacement string would read `$&` of a finding title as a back-reference).
 *
 * Quirks kept on purpose: the chapter heading and the TOC entry are Hebrew in English reports; the chapter is numbered "3." although the
 * builder's own headings go 1, 2, 4, 5 (the missing 3.).
 */

const SEV_WEIGHT: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
const SEV_LABEL: Record<string, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Info' };

export interface Golden5Source {
  severity?: unknown;
  title?: unknown;
  impact?: unknown;
  recs?: unknown;
  exception?: { active?: unknown } | null;
}

/** How many findings the chapter holds. */
export const GOLDEN5_COUNT = 5;

/**
 * The findings of the chapter, in rank order. Filter out excepted findings (acknowledged ones are active exceptions too), sort by severity weight
 * descending, take the top five. `.filter()` already returns a new array, so the input is never reordered.
 */
export function selectGolden5<T extends Golden5Source>(findings: readonly T[] | null | undefined): T[] {
  return (findings || [])
    .filter(function (f) { return !(f.exception && f.exception.active); })
    .sort(function (a, b) {
      return (SEV_WEIGHT[b.severity as string] !== undefined ? (SEV_WEIGHT[b.severity as string] as number) : -1)
           - (SEV_WEIGHT[a.severity as string] !== undefined ? (SEV_WEIGHT[a.severity as string] as number) : -1);
    })
    .slice(0, GOLDEN5_COUNT);
}

function trunc(s: unknown, n: number): string {
  s = String(s || '');
  return (s as string).length > n ? (s as string).slice(0, n) + '…' : (s as string);
}

export interface Golden5Card<T extends Golden5Source = Golden5Source> {
  /** 1-based rank (`#1` ...). */
  rank: number;
  finding: T;
  /** `(f.severity || 'low').toLowerCase()`: the class suffix and, through `label`, the badge text. */
  severity: string;
  /** The English badge text (`Critical` ... `Info`), the lower-case severity itself for an unknown one. */
  label: string;
  /** The title cut at 80 characters plus "…" (UNescaped). */
  title: string;
  /** The impact cut at 200 plus "…"; null when the finding has no impact (no impact line is printed; an empty array is truthy, so it prints an empty line, as the legacy did). */
  impact: string | null;
  /** The first recommendation that is not a preamble (`To remediate…`, `Perform the following…`, `Via the cloud…`) and does not end with ":" (else the impact), cut at 150 plus "…"; null = no line. */
  recommendation: string | null;
}

/** The printed content of each card of the chapter, from `selectGolden5`. */
export function golden5Cards<T extends Golden5Source>(findings: readonly T[] | null | undefined): Golden5Card<T>[] {
  return selectGolden5(findings).map(function (f, i) {
    const sev = ((f.severity as string) || 'low').toLowerCase();
    const preamblePatterns = [/^to remediate/i, /^perform the (?:following|steps)/i, /^via the cloud/i];
    const cleanRecs = (Array.isArray(f.recs) ? (f.recs as string[]) : [])
      .filter(function (r) { return !preamblePatterns.some(function (p) { return p.test(r.trim()); }) && !r.trim().endsWith(':'); });
    const rec = cleanRecs[0] || f.impact || '';
    return {
      rank: i + 1,
      finding: f,
      severity: sev,
      label: SEV_LABEL[sev] || sev,
      title: trunc(f.title, 80),
      impact: f.impact ? trunc(f.impact, 200) : null,
      recommendation: rec ? trunc(rec, 150) : null,
    };
  });
}

function esc(s: unknown): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildGolden5Html(findings: readonly Golden5Source[] | null | undefined): string {
  const cards = golden5Cards(findings);
  if (!cards.length) return '';

  const html = cards.map(function (c) {
    return '<div class="golden5-card sev-border-' + esc(c.severity) + '">\n' +
      '  <div class="golden5-header">\n' +
      '    <span class="golden5-rank">#' + c.rank + '</span>\n' +
      '    <span class="golden5-title">' + esc(c.title) + '</span>\n' +
      '    <span class="sev-badge sev-' + esc(c.severity) + '">' + esc(c.label) + '</span>\n' +
      '  </div>\n' +
      (c.impact !== null ? '  <p class="golden5-impact">' + esc(c.impact) + '</p>\n' : '') +
      (c.recommendation !== null ? '  <p class="golden5-rec">' + esc(c.recommendation) + '</p>\n' : '') +
      '</div>';
  }).join('\n');

  return '<section class="section-intro golden5-chapter" id="golden5">\n' +
    '  <h1>3. חמשת הממצאים המשמעותיים ביותר</h1>\n' +
    html + '\n' +
    '</section>';
}

/**
 * Inject the chapter into the finished report HTML, as the PDF and ZIP handlers do. exec-summary and scope-method are in the same <section> in the
 * builder's output; the only insertion point is after that combined section closes and before the findings-summary <section>. A TOC entry for
 * #golden5 goes between the exec-summary and scope-method entries. Returns the HTML unchanged when there is nothing to pick.
 */
export function injectGolden5(html: string, findings: readonly Golden5Source[] | null | undefined): string {
  const g5html = buildGolden5Html(findings);
  if (g5html) {
    // Use a replacer function — never a replacement string — so that
    // '$' characters in finding text are not misinterpreted as
    // back-references by String.prototype.replace().
    html = html.replace(
      /(<\/section>)(\s*)(<section\s[^>]*>\s*<h1\s+id="findings-summary")/,
      function (_, p1: string, p2: string, p3: string) { return p1 + p2 + g5html + '\n\n' + p3; }
    );
    // Also inject a TOC entry for #golden5.
    // buildReportHtml() generates its own TOC without a Golden 5 entry;
    // we add it between the exec-summary and scope-method entries.
    html = html.replace(
      /(<a href="#exec-summary">[^<]*<\/a><\/span>\s*<\/li>)(\s*<li[^>]*>\s*<span>\s*<a href="#scope-method">)/,
      function (_, p1: string, p2: string) { return p1 + '\n<li class="toc-item"><span><a href="#golden5">3. חמשת הממצאים המשמעותיים ביותר</a></span></li>' + p2; }
    );
  }
  return html;
}
