import { buildSecretFinding, extractSecretData } from '@legacy/secret-fill.js';
import { buildConfigFinding, CONFIG_VARIANTS, configDropdownEntries, extractConfigData, mergeTechnicalLines } from '@legacy/config-fill.js';
import { buildEapmFinding, extractEapmData, type LegacyBuilt, type LegacyTemplateSource } from '@legacy/template-fill.js';
import { buildVpcFinding, VPC_MULTI } from '@legacy/vpc-fill.js';

/**
 * Typed FACADE over the legacy smart-template modules (`static/js/src/{template,secret,config,vpc}-fill.js`, imported through the
 * `@legacy` alias and never copied). Smart templates rebuild the text of a finding from the DATA the finding already carries
 * (principal, resources, subscriptions, secret type ...); what cannot be found stays as a visible `<PLACEHOLDER>` and is listed
 * in `missing`. Pure: no React, no DOM.
 */

/** One entry of the template dropdown that is not a plain text template. `key` is the legacy variant name (`gcp-sa`, `secret-git`, `vpc-any-ip` ...). */
export interface SmartVariant {
  key: string;
  category: string;
  /** The title the legacy dropdown shows (may carry `<PLACEHOLDERS>`). */
  title: string;
  /** Severity a NEW finding gets (an existing finding keeps its own). */
  severity: string;
}

/**
 * The entries findings.js lists by hand (EAPM, the VPC "MULTIPLE accesses" one, SECR): their keys are the variant names the legacy
 * builders know, their titles are dropdown labels only. `templates.test.ts` compares keys, order and titles with the legacy source.
 */
const HAND_LISTED: readonly SmartVariant[] = [
  { key: 'gcp-sa', category: 'EAPM', title: 'GCP excessive access for service account <SERVICE_ACCOUNT_EMAIL>', severity: 'high' },
  { key: 'gcp-user', category: 'EAPM', title: 'GCP excessive access for user <USER_EMAIL>', severity: 'high' },
  { key: 'gcp-group', category: 'EAPM', title: 'GCP excessive access for group <GROUP_NAME>', severity: 'high' },
  { key: 'aws-role', category: 'EAPM', title: 'AWS excessive access for role <ROLE_NAME>', severity: 'high' },
  { key: 'vpc-multi', category: 'CSPM', title: 'VPC firewall rules should restrict MULTIPLE accesses', severity: 'high' },
  { key: 'secret-git', category: 'SECR', title: 'Git Credentials (<REPO_URL>)', severity: 'high' },
  { key: 'secret-private-key', category: 'SECR', title: 'Private Key', severity: 'high' },
  { key: 'secret-cloud-key', category: 'SECR', title: 'Cloud access key (AWS / GCP service account)', severity: 'high' },
  { key: 'secret-gcp-refresh', category: 'SECR', title: 'GCP Refresh Token', severity: 'high' },
  { key: 'secret-api-token', category: 'SECR', title: 'API token / PAT / secret key', severity: 'high' },
];

/** Every smart entry in the legacy dropdown order: the hand-listed ones, then the CSPM / HSPM / EOLM / VULN entries of `config-fill.js`. */
export function smartVariants(): SmartVariant[] {
  return [...HAND_LISTED, ...configDropdownEntries().map((e) => ({ key: e.smart, category: e.category, title: e.title, severity: e.severity || 'high' }))];
}

/** What a smart template reads: the TEXT of the open form (technical details one `Label: value` per line, recommendations one per line). */
export interface TemplateSource {
  title: string;
  description: string;
  impact: string;
  technical: readonly string[];
  /** Recommendations, one per line. */
  recs: string;
}

export interface SmartFill {
  title: string;
  description: string;
  impact: string;
  /** One recommendation per element. */
  recs: string[];
  /** `Reference: <url>` lines to merge into the technical details (`mergeTechnical`); references live ONLY there. */
  technicalAdd: string[];
  /** `<PLACEHOLDER>` names left unresolved (empty = everything was found). */
  missing: string[];
}

const toSource = (src: TemplateSource): LegacyTemplateSource => ({ title: src.title, description: src.description, impact: src.impact, technical: src.technical.join('\n'), recs: src.recs });

function build(key: string, category: string, src: TemplateSource): LegacyBuilt | null {
  const legacy = toSource(src);
  // The same dispatch as the legacy dropdown handler (findings.js): SECR -> secret, vpc-multi -> VPC, config variants -> config, else EAPM.
  if (category === 'SECR') return buildSecretFinding(key, extractSecretData(legacy), src.title);
  if (key === VPC_MULTI) return buildVpcFinding(src.description);
  if (CONFIG_VARIANTS.includes(key)) return buildConfigFinding(key, extractConfigData(legacy), src.title);
  return buildEapmFinding(key, extractEapmData(legacy));
}

/** Fill one smart variant from the open form's data. `null` when the legacy builders do not know the variant. */
export function fillSmartTemplate(key: string, category: string, src: TemplateSource): SmartFill | null {
  const built = build(key, category, src);
  if (!built) return null;
  const f = built.fields;
  return {
    title: f.title,
    description: f.description,
    impact: f.impact,
    recs: f.recs.split('\n').filter((l) => l.trim() !== ''),
    technicalAdd: f.technicalAdd ? [...f.technicalAdd] : [],
    missing: [...built.missing],
  };
}

/**
 * Add `add` lines (a `Reference: <url>` each) to a technical-details list WITHOUT listing any URL twice (same URL after normalising).
 * New lines go before the first existing Reference line, so the Wiz portal link stays last. Returns a NEW list; blank lines are dropped.
 */
export function mergeTechnical(technical: readonly string[], add: readonly string[]): string[] {
  return mergeTechnicalLines(
    technical.filter((l) => l.trim() !== ''),
    add,
  );
}
