/* eslint-disable no-restricted-syntax -- print colours of the PDF: the report HTML is standalone, it has no design tokens (same as build.ts / chart.ts) */
/**
 * The "End of Life" appendix of the PDF (user-approved 2026-12-17, `PdfFixes.eolAppendix`): the COMPLETE list behind the short summary of the combined
 * End-of-Life finding, one row per component and version with every resource it was found on. The customer gets only the PDF, so everything he has to fix
 * is here, ordered like the finding's `_eolRows` (severity, then the oldest EOL date).
 *
 * Additive on purpose (policy: feedback-pdf-generator-revertable): this module is only called behind the flag, it adds a TOC entry and one section at the
 * end of the report, and it reuses the report's own table styles and a few inline attributes, so the stylesheet and every byte of a report without rows stay as they were. A dash
 * means "Wiz did not supply it": nothing is invented.
 */
import { escapeAttr, escapeHtml } from './escape';
import { EOL_APPENDIX_LABEL, SUMMARY_ROWS, type EolRow } from '../../wiz/eolRows';
import { makeFindingAnchorId } from './helpers';
import type { ReportFinding, ReportLang } from './input';

export const EOL_APPENDIX_ANCHOR = 'appendix-b';

interface Strings {
  title: string;
  intro: string;
  legend: string;
  colNo: string;
  colComponent: string;
  colCurrent: string;
  colTarget: string;
  colEol: string;
  colResources: string;
  resourcesWord: string;
  /** The count text when there is exactly one resource. */
  oneResource: string;
  finding: string;
  /** The callout under the finding's technical list: points at the appendix. */
  pointerAll: string;
  pointerMore: (n: number) => string;
  arrow: string;
}

const STRINGS: Record<ReportLang, Strings> = {
  he: {
    title: "נספח ב' – רכיבים בסוף חיים לטיפול",
    intro: 'הנספח מפרט כל רכיב או מערכת הפעלה שהגיעו לסוף תמיכה, הגרסה הנוכחית, הגרסה המומלצת לשדרוג, תאריך סוף התמיכה וכל המשאבים שבהם הרכיב נמצא. הרשימה ממוינת לפי חומרה ואחר כך לפי תאריך סוף התמיכה (הישן ביותר ראשון).',
    legend: '“—” = המערכת לא סיפקה נתון זה. עבור חבילות תוכנה מוצג הנימוק והקובץ שבו נמצאה החבילה.',
    colNo: '#',
    colComponent: 'רכיב / מערכת הפעלה',
    colCurrent: 'גרסה נוכחית',
    colTarget: 'גרסה מומלצת',
    colEol: 'סוף תמיכה',
    colResources: 'משאבים',
    resourcesWord: 'משאבים',
    oneResource: 'משאב אחד',
    finding: 'ממצא',
    pointerAll: "הרשימה המלאה של הרכיבים והמשאבים בנספח ב'",
    pointerMore: (n) => `ועוד ${n} רכיבים נוספים – הרשימה המלאה בנספח ב'`,
    arrow: '←',
  },
  en: {
    title: 'Appendix B – End-of-Life Components to Remediate',
    intro: 'This appendix lists every component or operating system that reached end of support: its current version, the recommended version to move to, the end-of-support date and every resource it was found on. The list is ordered by severity, then by end-of-support date (oldest first).',
    legend: '“—” = the platform did not supply this value. For software packages the reason and the file where the package was found are shown.',
    colNo: '#',
    colComponent: 'Component / OS',
    colCurrent: 'Current version',
    colTarget: 'Recommended version',
    colEol: 'End of support',
    colResources: 'Resources',
    resourcesWord: 'resources',
    oneResource: '1 resource',
    finding: 'Finding',
    pointerAll: 'The full list of components and resources is in Appendix B',
    pointerMore: (n) => `${n} more components – the full list is in Appendix B`,
    arrow: '→',
  },
};

/** The findings that carry rows (the report may hold more than one combined End-of-Life finding, e.g. one per product). */
export const eolAppendixFindings = (findings: readonly ReportFinding[]): ReportFinding[] => findings.filter((f) => Array.isArray(f._eolRows) && f._eolRows.length > 0);

/** The title of the appendix as the table of contents prints it. */
export const eolAppendixTitle = (lang: ReportLang): string => STRINGS[lang].title;

const DASH = '—';
function rowHtml(r: EolRow, i: number, t: Strings): string {
  const note = r.note ? `<div class="muted" style="font-size:10px;margin-top:2px;" dir="auto">${escapeHtml(r.note)}</div>` : '';
  // Each name is its own left-to-right unit (an RTL page would otherwise move the commas around the names). The table layout is fixed, so a long name can never
  // widen the table past the page: it breaks inside the name only when it does not fit on a line of its own (overflow-wrap:anywhere), never at a hyphen.
  const names = r.resources.map((n, k) => `<span dir="ltr" style="display:inline-block;max-width:100%;overflow-wrap:anywhere;margin-inline-end:6px;">${escapeHtml(n)}${k < r.resources.length - 1 ? ',' : ''}</span>`).join(' ');
  const resources = r.resources.length
    ? `<div>${r.resources.length === 1 ? `<strong>${t.oneResource}</strong>` : `<strong>${r.resources.length}</strong> ${t.resourcesWord}`}</div><div style="font-size:10px;line-height:1.5;word-break:break-word;margin-top:2px;">${names}</div>`
    : DASH;
  return (
    `<tr style="break-inside:avoid;page-break-inside:avoid;">` +
    `<td style="text-align:center;">${i + 1}</td>` +
    `<td><strong dir="auto" style="overflow-wrap:anywhere;">${escapeHtml(r.component)}</strong>${note}</td>` +
    `<td dir="ltr" style="overflow-wrap:anywhere;">${r.version ? escapeHtml(r.version) : DASH}</td>` +
    `<td dir="ltr" style="overflow-wrap:anywhere;">${r.target ? escapeHtml(r.target) : DASH}</td>` +
    `<td dir="ltr" style="white-space:nowrap;">${r.eolDate ? escapeHtml(r.eolDate) : DASH}</td>` +
    `<td>${resources}</td>` +
    `</tr>`
  );
}

/** The table of contents entry (a `<li>` in the same markup as the others). */
export function eolAppendixTocItem(lang: ReportLang): string {
  return `\n        <li class="toc-item">\n            <span><a href="#${EOL_APPENDIX_ANCHOR}">${escapeHtml(eolAppendixTitle(lang))}</a></span>\n        </li>`;
}

/** The appendix section: a heading, the intro and one table per finding that carries rows. Starts on a new page. */
export function eolAppendixSection(findings: readonly ReportFinding[], lang: ReportLang): string {
  const t = STRINGS[lang];
  const withRows = eolAppendixFindings(findings);
  const tables = withRows
    .map((f) => {
      const rows = f._eolRows ?? [];
      const head = [t.colNo, t.colComponent, t.colCurrent, t.colTarget, t.colEol, t.colResources]
        .map((h) => `<th>${escapeHtml(h)}</th>`)
        .join('');
      const sub = withRows.length > 1 ? `<h2><a href="#${escapeAttr(makeFindingAnchorId(f.id))}">${t.finding} ${escapeHtml(f.id)} – ${escapeHtml(f.title)}</a></h2>` : '';
      return `${sub}
      <table class="report-table" style="table-layout:fixed;width:100%;">
        <colgroup><col style="width:5%"><col style="width:18%"><col style="width:12%"><col style="width:11%"><col style="width:12%"><col style="width:42%"></colgroup>
        <thead style="display:table-header-group;"><tr>${head}</tr></thead>
        <tbody>
          ${rows.map((r, i) => rowHtml(r, i, t)).join('\n          ')}
        </tbody>
      </table>`;
    })
    .join('\n');
  return `

    <section class="section-intro" style="break-before: page; page-break-before: always;">
      <h1 id="${EOL_APPENDIX_ANCHOR}">${escapeHtml(t.title)}</h1>
      <p>${escapeHtml(t.intro)}</p>
      <p class="muted">${escapeHtml(t.legend)}</p>
      ${tables}
    </section>`;
}

/** The component lines of the finding body end with a line that points at the appendix ("- ועוד N רכיבים — הרשימה המלאה בנספח ב'."): the callout below replaces it. */
const isPointerLine = (line: string): boolean => line.startsWith('- ') && line.includes(EOL_APPENDIX_LABEL);

/** The technical lines without the plain-text pointer line (the callout says it, bold and clickable). */
export const eolTechnicalWithoutPointer = (technical: readonly string[]): string[] => technical.filter((l) => !isPointerLine(String(l)));

/** A bold, boxed link to the appendix, so the customer does not miss that the finding body is only a summary. */
export function eolPointerCallout(rows: readonly EolRow[], lang: ReportLang): string {
  const t = STRINGS[lang];
  const more = rows.length - SUMMARY_ROWS;
  const text = more > 0 ? t.pointerMore(more) : t.pointerAll;
  return `<a href="#${EOL_APPENDIX_ANCHOR}" style="display:block;margin:10px 0 4px;padding:8px 12px;border:2px solid #15559b;border-radius:6px;background:#eef5fc;color:#0b3c5d;font-weight:bold;font-size:13px;text-decoration:none;">${escapeHtml(text)} ${t.arrow}</a>`;
}
