import { defaultPriorityForSeverity, hasPriority } from '../priority';
import { splitLines } from './html/escape';

/**
 * CSV IMPORT of findings: a port of the legacy "Import CSV" handler (`static/js/src/export.js:184-413`: `parseCSV`, `mapSeverity` and the `change` handler).
 * Pure (no DOM, no store): `parseCsvImport(text)` returns the findings the legacy code would have pushed, `assignCsvIds` gives the blank ones the legacy
 * `generateNextId` ids. The caller appends them to the working report (`ReportDocActions.append`); like legacy there is NO duplicate check, NO exclude
 * rules, NO product memory and NO templates.
 *
 * What the legacy handler does, kept as it is (the test cuts the REAL handler out of export.js and compares):
 *  - a small RFC 4180 parser: quoted fields with `,`, line breaks and `""`; CR is dropped; a row whose cells are all blank is skipped;
 *  - fewer than 2 rows (a header and a data row) is "empty";
 *  - headers are lower-cased and trimmed (this also drops a BOM); a file with a `rule.shortid` or `rule.name` header is the Wiz cloud-configuration format,
 *    anything else is the generic format (Hebrew or English headers);
 *  - Wiz: rows with no `rule.name` are skipped; id = `rule.shortid`; severity mapped; technical lines from the cloud provider, service, resource type and
 *    the two counters; impact = the `rule.risks` JSON array joined with ", " (any other text is kept as it is); policies from the `rule.externalreferences`
 *    JSON (`id – name`); recommendations = the remediation text split into lines; category KSPM for a Kubernetes provider or service, else CSPM;
 *  - generic: needs a title column (title / name / issue / כותרת), else it is refused; rows with no title are skipped; the category is upper-cased and an
 *    unknown one becomes CSPM; the technical, policies and recommendation cells are split into lines; an explicit priority cell is kept (trimmed);
 *  - severity: critical / high / medium / low / info (+ Hebrew and `informational`), anything else is medium;
 *  - BL-39: a blank priority gets the severity default (info has none).
 *
 * Two intended differences, both from the report store and not from this file: ids are made unique when the findings are appended (legacy could push the
 * same id twice), and the legacy alerts / toast text are the app's own messages.
 */

export type CsvImportSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type CsvImportFormat = 'wiz' | 'generic';

/** The legacy finding shape the importer produced (`evidence` is always empty). `id` is '' until `assignCsvIds` gives it one. */
export interface CsvImportedFinding {
  id: string;
  title: string;
  severity: CsvImportSeverity;
  category: string;
  description: string;
  impact: string;
  technical: string[];
  policies: string[];
  recs: string[];
  priority: string;
  owner: string;
  evidence: never[];
}

export type CsvImportFailure = 'empty' | 'no-title-column';
export type CsvImportResult = { ok: true; format: CsvImportFormat; findings: CsvImportedFinding[] } | { ok: false; reason: CsvImportFailure };

/** The category keys of the legacy `categoryMap` (findings.js:839): the only categories a generic CSV may name. */
const CATEGORIES: ReadonlySet<string> = new Set(['CSPM', 'KSPM', 'DSPM', 'VULN', 'NEXP', 'EAPM', 'HSPM', 'SECR', 'EOLM']);

/** `parseCSV` (export.js:192-247): RFC 4180, multi-line quoted fields; rows with only blank cells are dropped. */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const hasContent = (cells: readonly string[]) => cells.some((c) => c.trim() !== '');
  while (i < text.length) {
    const ch = text[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < text.length && text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i += 1;
        }
      } else {
        field += ch;
        i += 1;
      }
    } else if (ch === '"') {
      inQuotes = true;
      i += 1;
    } else if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
    } else if (ch === '\r') {
      i += 1; // skipped: "\r\n" ends the row at the "\n"
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (hasContent(row)) rows.push(row);
      row = [];
      i += 1;
    } else {
      field += ch;
      i += 1;
    }
  }
  row.push(field);
  if (hasContent(row)) rows.push(row);
  return rows;
}

/** `mapSeverity` (export.js:249-258): English or Hebrew name, anything else is medium. */
export function mapCsvSeverity(val: unknown): CsvImportSeverity {
  const v = String(val || '').toLowerCase().trim();
  if (v === 'critical' || v === 'קריטי') return 'critical';
  if (v === 'high' || v === 'גבוה') return 'high';
  if (v === 'medium' || v === 'בינוני') return 'medium';
  if (v === 'low' || v === 'נמוך') return 'low';
  if (v === 'info' || v === 'informational' || v === 'מידע') return 'info';
  return 'medium';
}

/** A cell, '' when the column is missing, the row is short or the cell is empty (legacy `col >= 0 ? (r[col] || '') : ''`). */
const cell = (r: readonly string[], col: number): string => (col >= 0 ? r[col] || '' : '');

const WIZ_COLUMNS = [
  'rule.shortid',
  'rule.name',
  'rule.severity',
  'rule.description',
  'rule.remediationinstructions',
  'rule.cloudprovider',
  'rule.servicetype',
  'rule.targetnativetype',
  'rule.risks',
  'rule.externalreferences',
  'rule.securitysubcategories',
  'analytics.totalfindingcount',
  'analytics.resourcecount',
  'analytics.criticalseverityfindingcount',
  'analytics.highseverityfindingcount',
] as const;

/** BL-39 `applyPriorityDefault`: a blank priority gets the severity default, a set one is kept. */
const withDefault = (priority: string, severity: string): string => (hasPriority(priority) ? priority : defaultPriorityForSeverity(severity));

function parseWiz(rows: string[][], headers: string[]): CsvImportedFinding[] {
  const col: Record<string, number> = {};
  for (const key of WIZ_COLUMNS) col[key] = headers.indexOf(key);
  const c = (key: (typeof WIZ_COLUMNS)[number]): number => col[key] as number;
  const out: CsvImportedFinding[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i] as string[];
    const name = cell(r, c('rule.name'));
    if (!name) continue;

    const shortId = cell(r, c('rule.shortid'));
    const severity = c('rule.severity') >= 0 ? mapCsvSeverity(r[c('rule.severity')]) : 'medium';
    const cloud = cell(r, c('rule.cloudprovider'));
    const service = cell(r, c('rule.servicetype'));
    const targetType = cell(r, c('rule.targetnativetype'));
    const totalFindings = cell(r, c('analytics.totalfindingcount'));
    const resourceCount = cell(r, c('analytics.resourcecount'));
    const risksRaw = cell(r, c('rule.risks'));
    const refsRaw = cell(r, c('rule.externalreferences'));

    const technical: string[] = [];
    if (cloud) technical.push(`Cloud Provider: ${cloud}`);
    if (service) technical.push(`Service: ${service}`);
    if (targetType) technical.push(`Resource Type: ${targetType}`);
    if (totalFindings) technical.push(`Total Findings: ${totalFindings}`);
    if (resourceCount) technical.push(`Affected Resources: ${resourceCount}`);

    let impact = '';
    try {
      const risks: unknown = JSON.parse(risksRaw);
      if (Array.isArray(risks) && risks.length) impact = risks.join(', ');
    } catch {
      impact = risksRaw;
    }

    const policies: string[] = [];
    try {
      const refs: unknown = JSON.parse(refsRaw);
      if (Array.isArray(refs)) {
        for (const ref of refs as Array<{ id?: unknown; name?: unknown }>) {
          let label = '';
          // A null entry throws here and, as in legacy, ends the list (the policies read so far are kept).
          if (ref.id) label += String(ref.id);
          if (ref.name && ref.name !== ref.id) label += (label ? ' – ' : '') + String(ref.name);
          if (label) policies.push(label);
        }
      }
    } catch {
      /* not JSON: no policies */
    }

    const cloudLower = cloud.toLowerCase();
    const serviceLower = service.toLowerCase();
    const category = cloudLower === 'kubernetes' || serviceLower === 'kubernetes' ? 'KSPM' : 'CSPM';
    const remediation = cell(r, c('rule.remediationinstructions'));

    out.push({
      id: shortId,
      title: name,
      severity,
      category,
      description: cell(r, c('rule.description')),
      impact,
      technical,
      policies,
      recs: remediation ? splitLines(remediation) : [],
      priority: withDefault('', severity),
      owner: '',
      evidence: [],
    });
  }
  return out;
}

function parseGeneric(rows: string[][], headers: string[]): CsvImportedFinding[] | null {
  const find = (names: readonly string[]): number => headers.findIndex((h) => names.includes(h));
  const colId = find(['id', 'finding id', 'מזהה']);
  const colTitle = find(['title', 'name', 'כותרת', 'issue']);
  const colSev = find(['severity', 'חומרה', 'risk']);
  const colCat = find(['category', 'קטגוריה']);
  const colDesc = find(['description', 'תיאור', 'details']);
  const colImpact = find(['impact', 'השפעה']);
  const colTech = find(['technical', 'פרטים טכניים']);
  const colPolicies = find(['policies', 'מדיניות']);
  const colRec = find(['recommendation', 'remediation', 'המלצות', 'המלצה', 'fix']);
  const colPriority = find(['priority', 'עדיפות']);
  const colOwner = find(['owner', 'בעלים', 'team', 'צוות']);
  if (colTitle === -1) return null;

  const out: CsvImportedFinding[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i] as string[];
    const title = r[colTitle] || '';
    if (!title) continue;
    let category = colCat >= 0 && r[colCat] ? (r[colCat] as string).trim().toUpperCase() : 'CSPM';
    if (!CATEGORIES.has(category)) category = 'CSPM';
    const severity = colSev >= 0 ? mapCsvSeverity(r[colSev]) : 'medium';
    const explicit = colPriority >= 0 && hasPriority(r[colPriority]) ? (r[colPriority] as string).trim() : '';
    out.push({
      id: colId >= 0 && r[colId] ? (r[colId] as string) : '',
      title,
      severity,
      category,
      description: colDesc >= 0 ? r[colDesc] || '' : '',
      impact: colImpact >= 0 ? r[colImpact] || '' : '',
      technical: colTech >= 0 ? splitLines(r[colTech] || '') : [],
      policies: colPolicies >= 0 ? splitLines(r[colPolicies] || '') : [],
      recs: colRec >= 0 ? splitLines(r[colRec] || '') : [],
      priority: withDefault(explicit, severity),
      owner: colOwner >= 0 ? r[colOwner] || '' : '',
      evidence: [],
    });
  }
  return out;
}

/**
 * N5 (round 2): the exporter (`neutraliseFormula`, csv.ts) prefixes a data cell that starts with `=`, `+`, `-`, `@`, TAB or CR with a single quote. The import
 * undoes exactly that: ONE leading `'` followed by one of those characters is dropped (so export then import is the identity for such cells); a `'` followed
 * by anything else is the user's own text and stays. Only data rows are touched (the header row never starts with a formula character).
 */
const NEUTRALISED_FORMULA = /^'(?=[=+\-@\t\r])/;
export function unneutraliseFormula(s: string): string {
  return s.replace(NEUTRALISED_FORMULA, '');
}

/** The text of a CSV file -> the findings the legacy import would have added (ids still blank where the file had none), or why not. */
export function parseCsvImport(text: string): CsvImportResult {
  const parsed = parseCsvRows(text);
  if (parsed.length < 2) return { ok: false, reason: 'empty' };
  const rows = parsed.map((r, i) => (i === 0 ? r : r.map(unneutraliseFormula)));
  const headers = (rows[0] as string[]).map((h) => h.toLowerCase().trim());
  if (headers.includes('rule.shortid') || headers.includes('rule.name')) return { ok: true, format: 'wiz', findings: parseWiz(rows, headers) };
  const findings = parseGeneric(rows, headers);
  return findings ? { ok: true, format: 'generic', findings } : { ok: false, reason: 'no-title-column' };
}

/**
 * The ids of the rows that came without one, the way legacy `generateNextId(prefix)` (findings.js:1010) gave them while pushing row after row: the next
 * number after the highest `PREFIX-<n>` among the findings already in the report AND the rows before it. Pure; `existingIds` is the report's ids.
 */
export function assignCsvIds(findings: readonly CsvImportedFinding[], existingIds: readonly string[]): CsvImportedFinding[] {
  const ids = [...existingIds];
  return findings.map((f) => {
    let id = f.id;
    if (!id) {
      const prefix = f.category || 'CSPM';
      const re = new RegExp(`^${prefix}-(\\d+)`);
      let max = 0;
      for (const existing of ids) {
        const m = re.exec(existing || '');
        if (m) max = Math.max(max, parseInt(m[1] as string, 10));
      }
      id = `${prefix}-${String(max + 1).padStart(3, '0')}`;
    }
    ids.push(id);
    return id === f.id ? f : { ...f, id };
  });
}
