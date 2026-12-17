/* eslint-disable no-restricted-syntax, no-var -- verbatim port of the legacy report builder: the CSS template carries raw colour literals and the legacy `var` declarations are kept as they are (byte-identical output is the contract). */
/**
 * `buildReportHtml`: a VERBATIM TypeScript port of static/js/src/findings.js:2914-4080 (Phase 7, work package F0a-2). Byte-identical output against the
 * real legacy page is the exit gate of the phase (`golden.test.ts`, oracle in `__fixtures__/`). So: NO refactoring, NO "improvements", NO normalisation
 * of quirks. The indentation, the template literal and the comments are the legacy ones on purpose, so a diff against findings.js stays readable.
 *
 * What changed (and only this): the inputs. The legacy function read ~15 DOM controls, the module singleton `state` and the cover image variable;
 * here they arrive as `ReportInput` (see input.ts, which reproduces what the controls hold). Inside the function a local `state` object keeps the
 * legacy expressions unchanged. Type annotations were added where TypeScript needed them; they do not change a byte of output.
 *
 * Legacy quirks kept on purpose (log them in the backlog, never fix them here): the literal text `state.findings` in the English strings (i18n.ts),
 * Hebrew chapter / status words in English reports, `reportRisk` read but never printed, the category-mode order depending on the findings-table sort
 * state, `escapeHtml` leaving quotes alone (use `escapeAttr` for attribute values).
 */
import { linkifyText } from '@legacy/linkify.js';
import { technicalListHtml } from '@legacy/report-technical.js';
import { buildSeverityChartSvg, calcRiskScore } from './chart';
import { escapeAttr, escapeHtml, isValidDataUrl, linesToListHtml, sanitizeDataUrl, stripMarkdown } from './escape';
import { calcDueDate, categoryMap, isAcknowledgedFinding, makeFindingAnchorId, severityEntry, severityMap, SEVERITY_KEYS, type SeverityEntry } from './helpers';
import { eolAppendixFindings, eolAppendixSection, eolAppendixTocItem, eolPointerCallout, eolTechnicalWithoutPointer } from './eolAppendix';
import { i18n, type ReportStrings } from './i18n';
import type { ReportFinding, ReportInput } from './input';

export interface BuildReportHtmlOptions {
  /** The DRAFT watermark (preview and report-HTML download of a loaded draft, the version PDF of a draft). Never for PDF / ZIP of the working report (D7). */
  isDraft?: boolean;
  /** Group by severity (excepted findings last) instead of by category. */
  severitySort?: boolean;
  /** The user-requested output changes of 2026-12-07. Every flag defaults to OFF (= the legacy output, byte for byte); see `ALL_PDF_FIXES`. */
  fixes?: PdfFixes;
}

/**
 * Additive, flag-gated PDF changes (user request 2026-12-07; policy: feedback-pdf-generator-revertable). Each flag is its own commit, so one `git revert`
 * restores the old output. The golden tests run with no flag (legacy bytes); `fixes.test.ts` pins the flagged output.
 */
export interface PdfFixes {
  /** Cover label "Subscription IDs:" becomes "מזהים נסרקים:" (English reports: "Scanned IDs:"). */
  scannedIdsLabel?: boolean;
  /** The executive summary keeps its paragraphs: blank lines start a new <p>, single line breaks stay line breaks (what the UI's `whitespace-pre-line` shows). */
  summaryParagraphs?: boolean;
  /** Chapter 4 (findings summary: heading, chart, table) starts on a new page, like every findings chapter. */
  summaryOwnPage?: boolean;
  /** Appendix B ("נספח ב'"): the full list behind the combined End-of-Life finding (one row per component and version, every resource, target version, EOL date). Only emitted when a finding carries `_eolRows`. */
  eolAppendix?: boolean;
}

/** What the app turns on for every report it builds (the golden tests deliberately do not). */
export const ALL_PDF_FIXES: Readonly<Required<PdfFixes>> = { scannedIdsLabel: true, summaryParagraphs: true, summaryOwnPage: true, eolAppendix: true };

      export function buildReportHtml(input: ReportInput, { isDraft = false, severitySort = false, fixes = {} }: BuildReportHtmlOptions = {}): string {
        // The legacy module singleton, rebuilt from the explicit input so every expression below stays the legacy one.
        const state = { findings: input.findings, severityMap: severityMap, findingsSortState: input.sort || { col: null, dir: 'asc' } };
        // Security audit M11: only a real image data URL reaches the cover <img src>; anything else = no cover image (the default cover).
        const coverImageDataUrl = isValidDataUrl(input.coverImage) ? input.coverImage : '';
        // BL-23: acknowledged findings are omitted from the PDF entirely (cards, TOC, counts, tables).
        // Excluded findings (exception.kind absent/'exclude' = legacy exception) render exactly as before.
        const reportFindings = state.findings.filter(function(f) { return !isAcknowledgedFinding(f); });
        function countRF(key: string) { return reportFindings.filter(function(f) { return f.severity === key; }).length; }
        const lang = input.lang || 'he';
        const t: ReportStrings = (i18n as Record<string, ReportStrings>)[lang] || i18n.he;
        const client          = input.client.trim();
        const subscriptionIds = input.subscriptionIds.trim();
        const cloud           = (input.cloud || '').trim();
        const env             = input.env.join(', ');
        const range       = input.range.trim();
        const consultant  = input.consultant.trim();
        const reportDate  = (input.reportDate || '').trim();
        const execSummary = input.execSummary.trim();
        const keyTopics   = input.keyTopics;
        const teamName    = input.teamName.trim() || 'CSPM Report';
        const orgName     = input.orgName.trim();
        const footerText  = input.footerText.trim();
        const coverNote   = input.coverNote.trim() || 'מסמך זה מסכם את ממצאי בדיקת האבטחה כפי שאותרו, כולל ניתוח סיכונים והמלצות לטיפול.';
        const reportVersion = input.reportVersion.trim();

        const critCount  = countRF('critical');
        const highCount  = countRF('high');
        const medCount   = countRF('medium');
        const lowCount   = countRF('low');
        const infoCount  = countRF('info');
        const riskScore  = calcRiskScore(state.findings);

        // Exception counts per severity (for summary table annotation)
        function countExcBySeverity(key: string) {
          return reportFindings.filter(function(f){ return f.severity === key && f.exception && f.exception.active; }).length;
        }
        const critExc = countExcBySeverity('critical');
        const highExc = countExcBySeverity('high');
        const medExc  = countExcBySeverity('medium');
        const lowExc  = countExcBySeverity('low');

        // ── Sorting and grouping logic ──
        var sortedFindings = reportFindings.slice();
        var findingsByCategory: Record<string, ReportFinding[]> = {};
        var findingsBySeverity: Record<string, ReportFinding[]> = {};
        var exceptedFindings: ReportFinding[] = [];

        if (severitySort) {
          // Severity-sort mode: separate excepted findings, group non-excepted by severity
          var nonExcepted: ReportFinding[] = [];
          sortedFindings.forEach(function(f) {
            if (f.exception && f.exception.active) {
              exceptedFindings.push(f);
            } else {
              nonExcepted.push(f);
            }
          });

          // Group non-excepted findings by severity
          var _sevOrder: Record<string, number> = { critical: 1, high: 2, medium: 3, low: 4, info: 5 };
          ['critical', 'high', 'medium', 'low', 'info'].forEach(function(sev) {
            findingsBySeverity[sev] = nonExcepted.filter(function(f) { return f.severity === sev; });
            // Within each severity tier, sort alphabetically by category
            findingsBySeverity[sev].sort(function(a, b) {
              var catA = (a.category || 'CSPM').toLowerCase();
              var catB = (b.category || 'CSPM').toLowerCase();
              if (catA < catB) return -1;
              if (catA > catB) return 1;
              return 0;
            });
          });

          // For the category-severity matrix, we still need findingsByCategory (all findings)
          sortedFindings.forEach(function(f) {
            var cat = f.category || 'CSPM';
            if (!findingsByCategory[cat]) findingsByCategory[cat] = [];
            findingsByCategory[cat]!.push(f);
          });
        } else {
          // Category mode: apply current UI sort order before grouping
          if (state.findingsSortState.col) {
            var _sevOrder: Record<string, number> = { critical: 1, high: 2, medium: 3, low: 4, info: 5 };
            sortedFindings.sort(function(a, b) {
              var va: string | number, vb: string | number;
              var col = state.findingsSortState.col;
              if (col === 'id') { va = a.id || ''; vb = b.id || ''; }
              else if (col === 'category') { va = a.category || ''; vb = b.category || ''; }
              else if (col === 'title') { va = (a.title || '').toLowerCase(); vb = (b.title || '').toLowerCase(); }
              else if (col === 'severity') { va = _sevOrder[a.severity] || 9; vb = _sevOrder[b.severity] || 9; }
              else if (col === 'owner') { va = (a.owner || '').toLowerCase(); vb = (b.owner || '').toLowerCase(); }
              else { va = ''; vb = ''; }
              if (va < vb) return state.findingsSortState.dir === 'asc' ? -1 : 1;
              if (va > vb) return state.findingsSortState.dir === 'asc' ? 1 : -1;
              return 0;
            });
          }

          // Group by category
          sortedFindings.forEach(function(f) {
            var cat = f.category || 'CSPM';
            if (!findingsByCategory[cat]) findingsByCategory[cat] = [];
            findingsByCategory[cat]!.push(f);
          });
        }

        // Build category-severity matrix for dashboard
        var catKeys = Object.keys(findingsByCategory);
        var catMatrixHtml = '';
        if (catKeys.length > 0) {
          catMatrixHtml = '<table class="report-table"><thead><tr><th>' + t.catHeader + '</th><th>' + t.critical + '</th><th>' + t.high + '</th><th>' + t.medium + '</th><th>' + t.low + '</th><th>' + t.info + '</th><th>' + t.totalHeader + '</th></tr></thead><tbody>';
          catKeys.forEach(function(cat) {
            var items = findingsByCategory[cat]!;
            var c = items.filter(function(f){return f.severity==='critical';}).length;
            var h = items.filter(function(f){return f.severity==='high';}).length;
            var m = items.filter(function(f){return f.severity==='medium';}).length;
            var l = items.filter(function(f){return f.severity==='low';}).length;
            var inf = items.filter(function(f){return f.severity==='info';}).length;
            catMatrixHtml += '<tr><td>' + escapeHtml(cat + ' – ' + (categoryMap[cat]||cat)) + '</td><td>' + c + '</td><td>' + h + '</td><td>' + m + '</td><td>' + l + '</td><td>' + inf + '</td><td>' + items.length + '</td></tr>';
          });
          catMatrixHtml += '</tbody></table>';
        }

        // Severity text in current report language
        function sevText(key: string): string {
          // Security audit M11: only the five known severities use the i18n / map text; anything else is the raw value, escaped (it used to be
          // inserted verbatim, and `t[key]` could even resolve an inherited property such as "constructor").
          if (!SEVERITY_KEYS.has(key)) return escapeHtml(String(key));
          return ((t as Record<string, unknown>)[key] || (state.severityMap[key] || {} as Partial<SeverityEntry>).text || key) as string;
        }

        // ── Helper function to build a single finding card ──
        function buildFindingCard(f: ReportFinding) {
          const sev = severityEntry(f.severity);
          const anchorId = makeFindingAnchorId(f.id);

          const liDir = (text: string) => /^[a-zA-Z]/.test((text || '').replace(/^[^a-zA-Z֐-׿]+/, '')) ? 'dir="ltr" style="text-align:left;"' : '';

          // Technical details: the Reference line(s) are never cut by the 12-item cap and the "full details" notes carry
          // the Reference URL as a link (report-technical.js)
          // EOL appendix (flag): the finding body is a summary, a bold link replaces the plain "full list in Appendix B" line
          const eolPointer = !!fixes.eolAppendix && Array.isArray(f._eolRows) && f._eolRows.length > 0;
          const technicalHtml = technicalListHtml(eolPointer ? eolTechnicalWithoutPointer(f.technical) : f.technical, {
            strip: text => stripMarkdown(text, true), liDir, lang, empty: `<p class="muted">${t.noTech}</p>`
          }) + (eolPointer ? eolPointerCallout(f._eolRows ?? [], lang) : '');

          const policyHtml = f.policies.length
            ? `<ul class="tag-list">${f.policies.slice(0, 4).map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`
            : `<p class="muted">${t.noPolicies}</p>`;

          const recHtml = f.recs.length
            ? `<ul>${f.recs.map(r => `<li ${liDir(r)}>${linkifyText(stripMarkdown(r, true), { mode: 'report', lang })}</li>`).join('')}</ul>`
            : `<p class="muted">${t.noRecs}</p>`;

          const priorityHtml = f.priority
            ? `<p><strong>${escapeHtml(f.priority)}</strong></p>`
            : `<p class="muted">${t.noPriority}</p>`;

          var evidenceArr = Array.isArray(f.evidence) ? f.evidence : (f.evidence ? [f.evidence] : []);
          // Filter out invalid data URLs for security
          evidenceArr = evidenceArr.filter(function(ev) { return isValidDataUrl(ev); });
          const evidenceHtml = evidenceArr.length
            ? `
               <div class="finding-section-title">${t.findingEvidence} (${evidenceArr.length} ${evidenceArr.length === 1 ? t.image : t.images})</div>
               <p class="muted">${t.evidenceText}</p>
               ${evidenceArr.map(function(ev, ei) { return '<div style="width:800px; max-width:100%; margin-top:8px;"><img src="' + escapeAttr(sanitizeDataUrl(ev)) + '" alt="Evidence ' + (ei+1) + '" class="evidence-img" style="width:100%; height:auto; border:1px solid #ccc; border-radius:4px; display:block; cursor:pointer;" onclick="document.getElementById(\'lightbox-overlay\').style.display=\'flex\'; document.getElementById(\'lightbox-img\').src=this.src;"></div>'; }).join('')}
              `
            : '';

          // Each card gets its own .page-section.finding-page section so the
          // card-splitter in pdf_service.py (card.closest('.finding-page') →
          // parentSection.remove()) removes only THIS card, not all siblings.
          return `
    <section class="page-section finding-page">
      <div class="finding-wrap">
      <div class="finding-card${(f.exception && f.exception.active) ? ' finding-card-exception' : ''}" id="${escapeAttr(anchorId)}">
        <div class="finding-header">
          <div>
            <div class="finding-title">${escapeHtml(f.title)}</div>
            <div class="finding-id">${t.findingIdLabel}: ${escapeHtml(f.id)}</div>
          </div>
          <div class="severity-badge ${sev.class}">${sevText(f.severity)}</div>
        </div>

        ${(f.exception && f.exception.active) ? `
        <div class="exception-banner-pdf">
          ⚠ ממצא מוחרג — אושר כחריגה מדיניות
          ${f.exception.reason ? '<div class="exception-reason-pdf">' + escapeHtml(f.exception.reason) + '</div>' : ''}
        </div>` : ''}

        <div class="finding-section-title">${t.findingDesc}</div>
        ${Array.isArray(f.description)
          ? (f.description.length ? '<ul>' + f.description.map(d => '<li>' + linkifyText(stripMarkdown(d, true), { mode: 'report', lang }) + '</li>').join('') + '</ul>' : '<p></p>')
          : '<p>' + linkifyText(stripMarkdown(f.description, true), { mode: 'report', lang }) + '</p>'}

        <div class="finding-section-title">${t.findingImpact}</div>
        ${Array.isArray(f.impact)
          ? (f.impact.length ? '<ul>' + f.impact.map(d => '<li>' + linkifyText(stripMarkdown(d, true), { mode: 'report', lang }) + '</li>').join('') + '</ul>' : '<p></p>')
          : '<p>' + linkifyText(stripMarkdown(f.impact, true), { mode: 'report', lang }) + '</p>'}

        <div class="detail-box">
          <div class="finding-section-title">${t.findingTech}</div>
          ${technicalHtml}
        </div>

        <div class="detail-box">
          <div class="finding-section-title">${t.findingPolicies}</div>
          ${policyHtml}
        </div>

        <div class="finding-section-title">${t.findingRecs}</div>
        ${recHtml}

        <div class="finding-section-title">${t.findingPriority}</div>
        ${priorityHtml}
        ${evidenceHtml}
      </div>
      </div>
    </section>
`;
        }

        // ── Build findings sections (category-based or severity-based) ──
        var findingsCategorySections = '';

        if (severitySort) {
          // Severity-based sections
          var severityLabels: Record<string, string> = {
            critical: 'ממצאים קריטיים',
            high: 'ממצאים בחומרה גבוהה',
            medium: 'ממצאים בחומרה בינונית',
            low: 'ממצאים בחומרה נמוכה',
            info: 'ממצאים מידעיים'
          };

          ['critical', 'high', 'medium', 'low', 'info'].forEach(function(sev) {
            var sevFindings = findingsBySeverity[sev];
            if (sevFindings && sevFindings.length > 0) {
              var cardsHtml = sevFindings.map(buildFindingCard).join('');
              findingsCategorySections += `
    <div class="finding-severity-header">
      <h2>${severityLabels[sev]} (${sevFindings.length})</h2>
    </div>
    ${cardsHtml}`;
            }
          });

          // Add excepted findings section at end
          if (exceptedFindings.length > 0) {
            var exceptedCardsHtml = exceptedFindings.map(buildFindingCard).join('');
            findingsCategorySections += `
    <div class="finding-severity-header">
      <h2>ממצאים מוחרגים (${exceptedFindings.length})</h2>
    </div>
    ${exceptedCardsHtml}`;
          }
        } else {
          // Category-based sections (current behavior)
          catKeys.forEach(function(cat) {
            var catLabel = categoryMap[cat] || cat;
            var catFindings = findingsByCategory[cat]!;
            var cardsHtml = catFindings.map(buildFindingCard).join('');

            // Category heading in a plain div (no .page-section class) so it does
            // not trigger break-after:page by itself.  It flows onto the same page
            // as the first card's section.  The per-card sections carry the
            // break-after:page rule, producing one finding per page.
            findingsCategorySections += `
    <div class="finding-category-header">
      <h2>${escapeHtml(cat + ' – ' + catLabel)}</h2>
    </div>
    ${cardsHtml}`;
          });
        }

        const treatmentTableHtml = reportFindings.map(f => {
          // (the legacy source looked up an unused `sev` severityMap entry here; dropped because noUnusedLocals rejects it, no output effect)
          const anchorId = makeFindingAnchorId(f.id);

          // חישוב יעד סגירה לפי תאריך דו"ח + עדיפות הממצא
          let dueDate = calcDueDate(reportDate, f.priority);
          if (!dueDate) {
            // אם אין תאריך דו"ח או עדיפות לא ידועה – השאר placeholder
            dueDate = 'DD/MM/YYYY';
          }
          
          const linkOpen  = `<a href="#${escapeAttr(anchorId)}">`;
          const linkClose = `</a>`;

          return (
            '<tr>' +
              '<td>' + linkOpen + escapeHtml(f.id)   + linkClose + '</td>' +
              '<td>' + linkOpen + escapeHtml(f.title)+ linkClose + '</td>' +
              '<td>' + sevText(f.severity) + '</td>' +
              '<td>' + (escapeHtml(f.owner) || t.ownerPlaceholder) + '</td>' +
              '<td>' + dueDate + '</td>' +
              '<td>' + ((f.exception && f.exception.active) ? 'מוחרג' : t.statusOpen) + '</td>' +
            '</tr>'
          );
        }).join('\n');

        const appendixHtml = reportFindings.map(f => {
          // Join all policies; empty array produces '' (falsy) → falls back to '—'
          const allPolicies = f.policies.join(', ');
          return `
            <tr>
              <td>${escapeHtml(f.id)}</td>
              <td>${allPolicies ? escapeHtml(allPolicies) : '—'}</td>
              <td>${allPolicies ? escapeHtml(allPolicies) : '—'}</td>
              <td></td>
            </tr>`;
        }).join('\n');

        const execSummaryHtml = execSummary
          ? (fixes.summaryParagraphs
              ? execSummary.split(/\r?\n[ \t]*\r?\n/).map(function(p) { return p.trim(); }).filter(Boolean)
                  .map(function(p) { return '<p>' + escapeHtml(p).replace(/\r?\n/g, '<br>') + '</p>'; }).join('\n      ')
              : `<p>${escapeHtml(execSummary)}</p>`)
          : `<p>${t.defaultExecSummary}</p>`;

        const keyTopicsHtml = linesToListHtml(keyTopics) ||
          `<p class="muted">${t.defaultKeyTopics}</p>`;

        const draftWatermarkStyle = isDraft ? `
<style>
.page-section {
  position: relative;
  isolation: isolate;
}
.page-section::before {
  content: "${lang === 'he' ? 'טיוטה' : 'DRAFT'}";
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%) rotate(-45deg);
  font-size: 120px;
  font-weight: 900;
  color: #888;
  opacity: 0.15;
  pointer-events: none;
  white-space: nowrap;
  z-index: -1;
}
</style>` : '';

        const html = `<!DOCTYPE html>
<html lang="${t.lang}" dir="${t.dir}">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(teamName)}</title>

<style>
  * { box-sizing: border-box; }

  body {
    margin: 0;
    padding-top: 30mm;    /* למסך – גובה ההאדר (22mm) + מרווח */
    padding-bottom: 22mm; /* למסך – גובה הפוטר (15mm) + מרווח */
    font-family: Arial, "Segoe UI", Tahoma, sans-serif;
    background: #e5edf7;
    color: #222;
  }

  .print-header {
    position: fixed;      /* למסך – קבוע */
    top: 0;
    left: 0;
    right: 0;
    height: 22mm;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4mm 20mm;
    background: linear-gradient(to left, #0b3c5d, #15559b);
    color: #f9fafb;
    font-size: 11px;
    z-index: 1000;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .print-footer {
    position: fixed;      /* למסך – קבוע */
    bottom: 0;
    left: 0;
    right: 0;
    height: 15mm;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 3mm 20mm;
    border-top: 1px solid #cbd5e1;
    background: #f8fafc;
    color: #64748b;
    font-size: 11px;
    z-index: 1000;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .page-title-main {
    font-weight: bold;
    font-size: 14px;
    letter-spacing: 0.5px;
  }

  .page-logo {
    font-size: 11px;
    opacity: 0.9;
  }

  .report-content {
    margin-top: 0;
    margin-bottom: 0;
    padding: 0 15mm;
  }

  .page-section {
    page-break-after: always;
    background: #ffffff;
    margin: 0 auto 10mm auto;
    padding: 14mm 10mm 12mm 10mm;
    box-shadow: 0 4px 12px rgba(15, 23, 42, 0.18);
    border-radius: 6px;
    border-top: 2px solid #0b3c5d;
  }

  .page-section:last-child {
    page-break-after: auto;
    margin-bottom: 0;
  }

  h1, h2, h3, h4 {
    margin-top: 8px;
    margin-bottom: 8px;
    color: #0b3c5d;
  }

  h1 {
    font-size: 26px;
    border-right: 4px solid #15559b;
    padding-right: 6px;
    margin-bottom: 10px;
    padding-top: 4px;
  }

  h2 {
    font-size: 19px;
    margin-top: 18px;
    border-right: 3px solid #1d4ed8;
    padding-right: 5px;
  }

  h3 {
    font-size: 15px;
    margin-top: 12px;
    color: #1e293b;
  }

  p {
    font-size: 13px;
    line-height: 1.6;
    margin: 4px 0;
    color: #111827;
  }

  ul, ol {
    font-size: 13px;
    line-height: 1.6;
    margin: 4px 0 4px 20px;
    color: #111827;
  }

  .muted {
    color: #6b7280;
    font-size: 12px;
  }

  /* Clickable URLs in finding text (linkify.js). Dark blue + underline: legible in grey print and still a
     real <a href> in the PDF. Long URLs wrap instead of clipping; isolate keeps the LTR URL intact in RTL. */
  a.finding-link {
    color: #1d4ed8;
    text-decoration: underline;
    overflow-wrap: anywhere;
    word-break: break-word;
    unicode-bidi: isolate;
  }

  .section-divider {
    border-top: 1px dashed #cbd5e1;
    margin: 15px 0;
  }

  .cover-page-inner {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    text-align: center;
    min-height: 220mm;
  }

  .cover-image {
    width: 100%;
    margin-bottom: 24px;
  }

  .cover-image img {
    display: block;
    margin: 0 auto;
  }

  .cover-main-title {
    font-size: 30px;
    font-weight: bold;
    margin-bottom: 10px;
    color: #0b3c5d;
  }

  .cover-subtitle {
    font-size: 16px;
    margin-bottom: 20px;
    color: #1f2937;
  }

  .cover-meta {
    margin-top: 25px;
    font-size: 14px;
    background: #eff6ff;
    border-radius: 6px;
    padding: 10px 12px;
    border: 1px solid #bfdbfe;
  }

  .cover-meta p {
    margin: 4px 0;
  }

  .cover-badge {
    margin-top: 40px;
    padding: 10px 15px;
    border-radius: 6px;
    font-size: 12px;
    background: #0b3c5d;
    color: #f9fafb;
    box-shadow: 0 2px 6px rgba(15, 23, 42, 0.35);
  }

  .toc-list {
    list-style: none;
    padding: 0;
    margin: 8px 0 0 0;
    font-size: 13px;
  }

  .toc-list a {
    color: #0b3c5d;
    text-decoration: none;
  }

  .toc-list a:hover {
    text-decoration: underline;
  }

  /* למסך – קפיצה מה-TOC עם מרווח מתחת להאדר */
  h1[id], h2[id], h3[id] {
    scroll-margin-top: 40mm;
  }

  .toc-item {
    display: flex;
    justify-content: space-between;
    border-bottom: 1px dotted #cbd5e1;
    padding: 4px 0;
  }

  .toc-item span {
    display: inline-block;
  }

  .toc-finding {
    padding-right: 20px;
    font-size: 12px;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    margin: 10px 0;
    font-size: 12px;
  }

  th, td {
    padding: 6px 8px;
    vertical-align: top;
    border: 1px solid #d1d5db;
  }

  th {
    background: linear-gradient(to left, #0b3c5d, #15559b);
    color: #f9fafb;
    font-weight: bold;
  }

  tbody tr:nth-child(odd) {
    background: #f9fbff;
  }

  tbody tr:nth-child(even) {
    background: #ffffff;
  }

  .finding-wrap {
    margin-top: 8px;
  }

  .finding-wrap:first-child {
    margin-top: 0;
  }

  .finding-card {
    border-radius: 6px;
    padding: 10px 12px;
    margin-bottom: 10px;
    font-size: 12px;
    background: #f9fafb;
    border: 1px solid #e2e8f0;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
    overflow: hidden;
  }

  .finding-card-exception {
    border-color: #bbf7d0;
  }

  .exception-banner-pdf {
    display: flex;
    flex-direction: column;
    gap: 4px;
    background: #f0fdf4;
    border: 1px solid #22c55e;
    border-right: 5px solid #16a34a;
    border-radius: 5px;
    padding: 8px 12px;
    margin-bottom: 10px;
    font-size: 12px;
    font-weight: 700;
    color: #15803d;
    letter-spacing: 0.2px;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .exception-reason-pdf {
    font-size: 11px;
    font-weight: 400;
    color: #166534;
    line-height: 1.5;
    margin-top: 3px;
  }

  .finding-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 6px;
    border-bottom: 1px solid #e5e7eb;
    padding-bottom: 4px;
  }

  .finding-title {
    font-weight: bold;
    font-size: 13px;
    color: #0b3c5d;
  }

  .finding-id {
    font-size: 11px;
    color: #6b7280;
  }

  .severity-badge,
  .sev-badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    color: #fff;
    font-weight: bold;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.35);
    /* Prevent mid-word wrap when badge is a flex item under compression.
       white-space:nowrap: Hebrew text (e.g. "קריטי") must not split across lines.
       flex-shrink:0: badge must not be compressed when .finding-header flex row
       is tight due to a long title (reproduces on EAPM-006, 109-char title).
       Both properties apply to .toc-item .severity-badge and the Top 5 proposal
       too — write once here rather than duplicating in per-section rules. */
    white-space: nowrap;
    flex-shrink: 0;
  }

  .sev-critical { background: #b91c1c; }
  .sev-high     { background: #ef4444; }
  .sev-medium   { background: #f97316; }
  .sev-low      { background: #22c55e; }
  .sev-info     { background: #6b7280; }

  /* ── Top 5 — "3. חמשת הממצאים המשמעותיים ביותר" (#golden5) ─────────────────
     Markup: static/js/src/export.js → buildGolden5Html()
     RTL: logical properties only (inline-start = right, inline-end = left). */
  .golden5-chapter h1 { margin-bottom: 12px; }

  .golden5-card {
    padding-inline-start: 10px;
    padding-block-start: 0;
    padding-block-end: 9px;
    margin-block-end: 9px;
    border-inline-start: 3px solid #9ca3af;
    border-block-end: 1px solid #e5e7eb;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .golden5-card:last-child {
    margin-block-end: 0;
    padding-block-end: 0;
    border-block-end: 0;
  }
  .sev-border-critical { border-inline-start-color: #b91c1c; }
  .sev-border-high     { border-inline-start-color: #ef4444; }
  .sev-border-medium   { border-inline-start-color: #f97316; }
  .sev-border-low      { border-inline-start-color: #22c55e; }
  .sev-border-info     { border-inline-start-color: #6b7280; }

  .golden5-header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-block-end: 3px;
    margin-block-end: 5px;
    border-block-end: 1px solid #e5e7eb;
  }
  .golden5-rank {
    direction: ltr;
    unicode-bidi: isolate;
    flex-shrink: 0;
    min-width: 26px;
    padding: 2px 7px;
    border-radius: 999px;
    background: #0b3c5d;
    color: #ffffff;
    font-size: 11px;
    font-weight: bold;
    line-height: 1.2;
    text-align: center;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .golden5-title {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    font-weight: bold;
    line-height: 1.3;
    color: #0b3c5d;
    unicode-bidi: plaintext;
    text-align: start;
    overflow-wrap: break-word;
  }
  .golden5-chapter .sev-badge {
    font-size: 10px;
    padding: 1px 7px;
    box-shadow: none;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .golden5-impact {
    font-size: 11.5px;
    line-height: 1.5;
    color: #374151;
    margin-block-start: 0;
    margin-block-end: 4px;
    unicode-bidi: plaintext;
    text-align: start;
    overflow-wrap: break-word;
  }
  .golden5-rec {
    font-size: 11.5px;
    line-height: 1.5;
    color: #1f2937;
    margin-block-start: 0;
    margin-block-end: 0;
    padding: 4px 8px;
    background: #f5f8fb;
    border-block-start: 1px solid #e5e7eb;
    border-block-end: 1px solid #e5e7eb;
    border-inline-end: 1px solid #e5e7eb;
    border-inline-start: 2px solid #0b3c5d;
    border-radius: 4px;
    text-align: start;
    overflow-wrap: break-word;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .golden5-rec::before {
    content: "המלצה: ";
    font-weight: bold;
    color: #0b3c5d;
  }

  .finding-section-title {
    font-weight: bold;
    margin-top: 6px;
    margin-bottom: 2px;
    color: #111827;
  }

  .tag-list {
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 11px;
  }

  .tag-list li {
    display: inline-block;
    margin-left: 5px;
    margin-bottom: 3px;
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid #cbd5e1;
    background: #eff6ff;
    color: #1e3a8a;
    word-break: break-word;
    max-width: 100%;
  }

  .two-column {
    display: flex;
    gap: 10px;
    margin-top: 4px;
  }

  .two-column > div {
    flex: 1;
    min-width: 0;
    background: #ffffff;
    border-radius: 4px;
    border: 1px solid #e5e7eb;
    padding: 6px;
    overflow: hidden;
    word-wrap: break-word;
    overflow-wrap: break-word;
  }

  .detail-box {
    background: #ffffff;
    border: 1px solid #e5e7eb;
    border-radius: 4px;
    padding: 6px;
    margin-top: 4px;
    overflow: hidden;
    word-wrap: break-word;
    overflow-wrap: break-word;
  }

  img {
    max-width: 100%;
    height: auto;
  }

  /* --------- PRINT – יציב ל-PDF --------- */
  @media print {
    body {
      background: #ffffff;
      margin: 0;
      padding: 0;       /* לא סומכים על padding של body בפרינט */
    }

    /* האדר: פעם אחת בראש המסמך, לא קבוע מעל שאר הדפים */
    .print-header {
      position: static !important;
      height: auto;
      padding: 4mm 20mm 2mm;
      z-index: 0;
    }

    /* הפוטר: קבוע בתחתית כל עמוד, מרחף מעל מרווח ה-@page התחתון */
    .print-footer {
      position: fixed !important;
      bottom: 0;
      left: 0;
      right: 0;
      height: 15mm;
      padding: 3mm 20mm;
      border-top: 1px solid #cbd5e1;
      background: #f8fafc;
      z-index: 10;
    }

    .report-content {
      margin-top: 0;
      margin-bottom: 0;
      padding: 0 15mm 0 15mm;
    }

    .page-section {
      box-shadow: none;
      margin: 0 auto 10mm auto;
      border-radius: 0;
      page-break-after: always;
    }

    .page-section:last-child {
      page-break-after: auto;
    }

    h1, h2, h3, h4 {
      margin-top: 8px;  /* בפרינט אין header fixed מעליהם */
    }

    .finding-wrap {
      break-inside: auto;
      page-break-inside: auto;
      margin-top: 10px;
    }

    .finding-wrap:first-child {
      padding-top: 0;
    }

    .finding-card {
      page-break-inside: auto;
      break-inside: auto;
      margin: 0 0 10px 0;
      overflow: visible;
    }

    .finding-header {
      break-inside: avoid;
      page-break-inside: avoid;
      break-after: avoid;
      page-break-after: avoid;
    }

    .finding-section-title {
      break-after: avoid;
      page-break-after: avoid;
    }

    .finding-severity-header {
      break-after: avoid;
      page-break-after: avoid;
    }

    .finding-card li {
      break-inside: avoid;
      page-break-inside: avoid;
    }
  }
</style>
${draftWatermarkStyle}
</head>
<body>

  <div class="print-header">
    <div class="page-title-main">${escapeHtml(teamName)}</div>
    ${orgName ? '<div class="page-logo">' + escapeHtml(orgName) + '</div>' : ''}
  </div>

  <div class="print-footer">
    ${footerText ? '<div>' + escapeHtml(footerText) + '</div>' : '<div></div>'}
    <div>${t.reportDateFooter}: ${escapeHtml(reportDate || 'DD/MM/YYYY')}</div>
  </div>

  <main class="report-content">

    <section class="page-section cover">
      <div class="cover-page-inner">
        <div class="cover-main-title">${escapeHtml(teamName)}</div>
        <div class="cover-subtitle">${t.coverSubtitle}</div>
        ${coverImageDataUrl ? '<div class="cover-image"><img src="' + escapeAttr(coverImageDataUrl) + '" alt="CSPM Report Cover" style="width:100%;max-height:280px;object-fit:contain;border-radius:8px;"></div>' : ''}

        <div class="cover-meta">
          <p><strong>${t.clientLabel}:</strong> ${escapeHtml(client || '__________')}</p>
          ${subscriptionIds ? `<p><strong>${fixes.scannedIdsLabel ? (lang === 'he' ? 'מזהים נסרקים' : 'Scanned IDs') : 'Subscription IDs'}:</strong> ${escapeHtml(subscriptionIds).replace(/\n/g, ', ')}</p>` : ''}
          <p><strong>${t.cloudLabel}:</strong> ${escapeHtml(cloud || '__________')}</p>
          ${env ? `<p><strong>${t.envLabel}:</strong> ${escapeHtml(env)}</p>` : ''}
          <p><strong>${t.rangeLabel}:</strong> ${escapeHtml(range || '__________')}</p>
          <p><strong>${t.consultantLabel}:</strong> ${escapeHtml(consultant || '__________')}</p>
          <p><strong>${t.dateLabel}:</strong> ${escapeHtml(reportDate || '__________')}</p>
          ${reportVersion ? `<p><strong>${t.versionLabel}:</strong> ${escapeHtml(reportVersion)}</p>` : ''}
        </div>

        <div class="cover-badge">
          ${escapeHtml(coverNote)}
        </div>
      </div>
    </section>

    <section class="page-section">
      <h1>${t.toc}</h1>

        <ul class="toc-list">
        <li class="toc-item">
            <span><a href="#exec-summary">${t.execSummary}</a></span>
        </li>
        <li class="toc-item">
            <span><a href="#scope-method">${t.scopeMethod}</a></span>
        </li>
        <li class="toc-item">
            <span><a href="#findings-summary">${t.findingsSummary}</a></span>
        </li>
        <li class="toc-item">
            <span><a href="#detailed-findings">${t.detailedFindings}</a></span>
        </li>
        ${(function() {
          // Build TOC findings list in the same order as the body
          var tocFindings: ReportFinding[] = [];
          if (severitySort) {
            // Severity-sort mode: critical → high → medium → low → info → excepted
            ['critical', 'high', 'medium', 'low', 'info'].forEach(function(sev) {
              if (findingsBySeverity[sev]) {
                tocFindings = tocFindings.concat(findingsBySeverity[sev]);
              }
            });
            tocFindings = tocFindings.concat(exceptedFindings);
          } else {
            // Category mode: use reportFindings as-is
            tocFindings = reportFindings;
          }
          return tocFindings.map(function(f) {
            var sev = severityEntry(f.severity);
            return '<li class="toc-item toc-finding"><span><a href="#' + escapeAttr(makeFindingAnchorId(f.id)) + '">' + escapeHtml(f.id) + ' – ' + escapeHtml(f.title) + '</a></span><span class="severity-badge ' + sev.class + '" style="font-size:9px;padding:1px 6px;">' + sevText(f.severity) + '</span></li>';
          }).join('\n');
        })()}
        <li class="toc-item">
            <span><a href="#recommendations">${t.recommendations}</a></span>
        </li>
        <li class="toc-item">
            <span><a href="#appendix-a">${t.appendix}</a></span>
        </li>${fixes.eolAppendix && eolAppendixFindings(reportFindings).length ? eolAppendixTocItem(lang) : ''}
        </ul>

    </section>

    <section class="page-section">
      <h1 id="exec-summary">${t.execSummary}</h1>
      ${execSummaryHtml}
      <p><strong>${t.riskLabel}:</strong> ${escapeHtml(riskScore.label || ((t as unknown as Record<string, string | undefined>)[riskScore.level] || '—'))} (מחושב אוטומטית).</p>
      <!-- BUG NOTE: calcRiskScore() weights (critical:10, high:7, medium:4, low:1) differ
           from the domain model in CONTEXT.md (critical:4, high:3, medium:2, low:1).
           The reportRisk free-text field is preserved in state but not rendered here to
           avoid contradicting the computed label. Track as a separate weight-fix task. -->
      ${reportFindings.length ? '<p><strong>' + t.riskScoreLabel + ':</strong> ' + riskScore.percent + '% (' + ((t as unknown as Record<string, string | undefined>)[riskScore.level] || riskScore.label) + ') ' + t.riskScoreSuffix + '</p>' : ''}
    </section>

    <section class="section-intro" style="margin-top: 2rem;">
      <h2 id="scope-method">${t.scopeMethod}</h2>
      <h3>${t.scopeTitle}</h3>
      <p>${t.scopeText}</p>

      <h3>${t.toolsTitle}</h3>
      <p>${t.toolsText}</p>

      <h3>${t.methodTitle}</h3>
      <ul>
        ${t.methodItems.map(function(item) { return '<li>' + item + '</li>'; }).join('\n        ')}
      </ul>
    </section>

    <section class="section-intro"${fixes.summaryOwnPage ? ' style="break-before: page; page-break-before: always;"' : ''}>
      <h1 id="findings-summary">${t.findingsSummary}</h1>
      <p>${t.findingsSummaryText}</p>

      ${buildSeverityChartSvg({ critical: critCount, high: highCount, medium: medCount, low: lowCount, info: infoCount }, { critical: t.critical, high: t.high, medium: t.medium, low: t.low, info: t.info })}

      <table class="report-table">
        <thead>
          <tr>
            <th>${t.sevHeader}</th>
            <th>${t.countHeader}</th>
            <th>${t.notesHeader}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>${t.critical}</td>
            <td>${critCount}${critExc ? ' <span style="font-size:10px;color:#888;">(כולל ' + critExc + ' מוחרגים)</span>' : ''}</td>
            <td>${t.critNote}</td>
          </tr>
          <tr>
            <td>${t.high}</td>
            <td>${highCount}${highExc ? ' <span style="font-size:10px;color:#888;">(כולל ' + highExc + ' מוחרגים)</span>' : ''}</td>
            <td>${t.highNote}</td>
          </tr>
          <tr>
            <td>${t.medium}</td>
            <td>${medCount}${medExc ? ' <span style="font-size:10px;color:#888;">(כולל ' + medExc + ' מוחרגים)</span>' : ''}</td>
            <td>${t.medNote}</td>
          </tr>
          <tr>
            <td>${t.low}</td>
            <td>${lowCount}${lowExc ? ' <span style="font-size:10px;color:#888;">(כולל ' + lowExc + ' מוחרגים)</span>' : ''}</td>
            <td>${t.lowNote}</td>
          </tr>
          <tr>
            <td>${t.info}</td>
            <td>${infoCount}</td>
            <td>${t.infoNote}</td>
          </tr>
        </tbody>
      </table>

      <h2>${t.keyTopics}</h2>
      ${keyTopicsHtml}

      ${catKeys.length > 1 ? '<h2>' + t.catBreakdown + '</h2>' + catMatrixHtml : ''}
    </section>

    <section class="section-intro findings-intro">
      <h1 id="detailed-findings">${t.detailedFindings}</h1>
      <p>
        ${t.detailedFindingsText}
      </p>
      ${!findingsCategorySections ? '<p class="muted">' + t.noFindings + '</p>' : ''}
    </section>
    ${findingsCategorySections}

    <section class="section-intro">
      <h1 id="recommendations">${t.recommendations}</h1>
      <p>${t.recsText}</p>

      <table class="report-table">
        <thead>
          <tr>
            <th>${t.colId}</th>
            <th>${t.colDesc}</th>
            <th>${t.colSev}</th>
            <th>${t.colOwner}</th>
            <th>${t.colDue}</th>
            <th>${t.colStatus}</th>
          </tr>
        </thead>
        <tbody>
          ${treatmentTableHtml || '<tr><td colspan="6">' + t.noFindings + '</td></tr>'}
        </tbody>
      </table>
    </section>

    <section class="section-intro">
      <h1 id="appendix-a">${t.appendix}</h1>
      <p>${t.appendixText}</p>

      <table class="report-table">
        <thead>
          <tr>
            <th>${t.colId}</th>
            <th>${t.colPolicy}</th>
            <th>${t.colFramework}</th>
            <th>${t.colNotes}</th>
          </tr>
        </thead>
        <tbody>
          ${appendixHtml || '<tr><td colspan="4">' + t.noFindings + '</td></tr>'}
        </tbody>
      </table>
    </section>${fixes.eolAppendix && eolAppendixFindings(reportFindings).length ? eolAppendixSection(reportFindings, lang) : ''}

  </main>

  <div id="lightbox-overlay" style="display:none; position:fixed; inset:0; background:rgba(0,0,0,0.85); z-index:9999; justify-content:center; align-items:center; cursor:pointer;" onclick="this.style.display='none';">
    <img id="lightbox-img" src="" alt="תמונה מוגדלת" style="max-width:95vw; max-height:95vh; border-radius:6px; box-shadow:0 0 30px rgba(0,0,0,0.5);">
  </div>

</body>
</html>`;

        return html;
      }
