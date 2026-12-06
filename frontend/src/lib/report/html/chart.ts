/* eslint-disable no-restricted-syntax -- verbatim port of the legacy report builder: the chart colours are part of the byte-identical output (raw colour literals are the contract here). */
/**
 * The risk score and the severity pie chart PRINTED in the PDF: a VERBATIM port of `calcRiskScore` (findings.js:2716) and
 * `buildSeverityChartSvg` (findings.js:2743). The weights here (10/7/4/1) are NOT the 4/3/2/1 of Review's risk tier: both are legacy
 * truths and are deliberately not unified (a PDF change, decision D10).
 */

export interface PrintedRiskScore {
  score: number;
  percent: number;
  label: string;
  level: string;
}

/** `calcRiskScore()` of the legacy page, over an explicit list (the legacy one read the module singleton `state.findings`). */
export function calcRiskScore(findings: ReadonlyArray<{ severity?: unknown; exception?: { active?: unknown } | null }>): PrintedRiskScore {
  const weights: Record<string, number> = { critical: 10, high: 7, medium: 4, low: 1, info: 0 };
  let total = 0;
  // Any active exception scores zero: legacy 'exclude' (kept in the PDF) and 'acknowledge' (hidden from it).
  const scored = findings.filter(function (f) { return !(f.exception && f.exception.active); });
  const maxPossible = scored.length * 10;
  scored.forEach(function (f) {
    total += weights[f.severity as string] || 0;
  });
  if (!scored.length) return { score: 0, percent: 0, label: '—', level: '' };
  const percent = Math.round((total / maxPossible) * 100);
  let label: string, level: string;
  if (percent >= 75) { label = 'קריטית'; level = 'critical'; }
  else if (percent >= 50) { label = 'גבוהה'; level = 'high'; }
  else if (percent >= 25) { label = 'בינונית'; level = 'medium'; }
  else { label = 'נמוכה'; level = 'low'; }
  return { score: total, percent: percent, label: label, level: level };
}

export type SeverityCounts = Partial<Record<string, number>>;

export function buildSeverityChartSvg(counts: SeverityCounts, labelOverrides?: Partial<Record<string, string>>): string {
  // counts = { critical: N, high: N, medium: N, low: N, info: N }
  const colors: Record<string, string> = { critical: '#b91c1c', high: '#ef4444', medium: '#f97316', low: '#22c55e', info: '#6b7280' };
  const labels: Partial<Record<string, string>> = labelOverrides || { critical: 'קריטי', high: 'גבוה', medium: 'בינוני', low: 'נמוך', info: 'מידע' };
  let total = 0;
  const slices: Array<{ key: string; count: number; color: string | undefined; label: string | undefined }> = [];
  ['critical', 'high', 'medium', 'low', 'info'].forEach(function (k) {
    const n = counts[k] || 0;
    if (n > 0) slices.push({ key: k, count: n, color: colors[k], label: labels[k] });
    total += n;
  });
  if (total === 0) return '';

  // Build SVG pie chart (pie only, no legend inside SVG)
  const cx = 100, cy = 100, r = 80;
  let angle = -Math.PI / 2;
  let paths = '';
  slices.forEach(function (s) {
    const sweep = (s.count / total) * 2 * Math.PI;
    const x1 = cx + r * Math.cos(angle);
    const y1 = cy + r * Math.sin(angle);
    const x2 = cx + r * Math.cos(angle + sweep);
    const y2 = cy + r * Math.sin(angle + sweep);
    const large = sweep > Math.PI ? 1 : 0;
    paths += '<path d="M' + cx + ',' + cy + ' L' + x1.toFixed(2) + ',' + y1.toFixed(2) +
      ' A' + r + ',' + r + ' 0 ' + large + ',1 ' + x2.toFixed(2) + ',' + y2.toFixed(2) +
      ' Z" fill="' + s.color + '"/>';
    angle += sweep;
  });

  // HTML legend beside the chart
  let legendItems = '';
  slices.forEach(function (s) {
    legendItems += '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">' +
      '<span style="display:inline-block;width:14px;height:14px;border-radius:3px;background:' + s.color + ';flex-shrink:0;"></span>' +
      '<span style="font-size:13px;color:#333;font-family:Arial;">' + s.label + ' (' + s.count + ')</span>' +
      '</div>';
  });

  return '<div style="display:flex;align-items:center;justify-content:center;gap:30px;margin:16px 0;">' +
    '<svg width="200" height="200" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">' +
    paths + '</svg>' +
    '<div style="display:flex;flex-direction:column;">' + legendItems + '</div>' +
    '</div>';
}
