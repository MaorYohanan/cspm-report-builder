import type { LegacyFinding, LegacySnapshot } from '../lib/report/legacy';
import { FINDINGS } from './findings';
import { REPORT } from './report';
import type { Finding } from './types';

/**
 * THE ONLY place that turns the fixtures into a `ReportDoc` seed (the MOCK instance of the report store reads it, the LIVE one
 * never does: ESLint + a test keep `src/lib/report` and `src/data/report` free of other `src/mocks` imports). It speaks the legacy
 * snapshot format on purpose: the mock doc goes through exactly the same `normalizeSnapshot` -> `fromLegacy` path as a real one.
 */

/** `2026-11-30` -> `30/11/2026` (the legacy date text). */
const ddmmyyyy = (iso: string): string => {
  const [y = '', m = '', d = ''] = iso.split('-');
  return `${d}/${m}/${y}`;
};

function legacyFinding(f: Finding): LegacyFinding {
  const exception =
    f.state === 'normal'
      ? { active: false, reason: '' }
      : f.state === 'temporary'
        ? { active: true, reason: '', source: 'temp_excepted' }
        : { active: true, reason: f.exception?.reason ?? '', ...(f.state === 'acknowledged' ? { kind: 'acknowledge' as const } : {}) };
  return {
    id: f.id,
    title: f.title,
    severity: f.severity,
    category: f.category,
    description: f.description,
    impact: f.impact,
    technical: f.technical.map((l) => (l.value ? `${l.label}: ${l.value}` : l.label)),
    policies: [...f.standards],
    recs: [...f.recommendations],
    priority: f.priority,
    owner: f.owner,
    evidence: [],
    exception,
    notes: f.notes ? [{ text: f.notes, time: f.updatedAt }] : [],
    ...(f.looseMatch ? { _matchedLoosely: true as const } : {}),
  };
}

/** The mock report as a legacy snapshot (fresh objects on every call). */
export function mockReportSnapshot(): LegacySnapshot {
  return {
    version: 1,
    meta: {
      client: REPORT.client,
      subscriptionIds: [...new Set(REPORT.envStages.flatMap((s) => s.subscriptions))].join('\n'),
      cloud: REPORT.cloud,
      env: REPORT.envStages.map((s) => s.env).join(','),
      range: `${ddmmyyyy(REPORT.scanFrom)} - ${ddmmyyyy(REPORT.scanTo)}`,
      consultant: REPORT.consultant,
      reportDate: ddmmyyyy(REPORT.reportDate),
      reportRisk: '',
      execSummary: REPORT.execSummary,
      keyTopics: REPORT.keyTopics.map((k) => k.title).join('\n'),
      teamName: REPORT.team,
      orgName: '',
      footerText: REPORT.footer,
      coverNote: '',
      coverImage: null,
      reportVersion: REPORT.version,
      reportLang: REPORT.language,
    },
    findings: FINDINGS.map(legacyFinding),
  };
}
