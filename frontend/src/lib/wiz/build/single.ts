import type { LegacyFinding } from '../../report/legacy';
import type { BuildContext } from '../buildApi';
import type { WizNode, WizQueryTypeId } from '../types';
import { buildConfig } from './config';
import { buildData } from './dspm';
import { buildExcessiveAccess } from './eapm';
import { buildEndOfLife, buildInventory } from './eol';
import { buildHostConfig } from './host';
import { buildIssue } from './issues';
import { buildMalware } from './malware';
import { buildNetworkExposure } from './network';
import { buildSecret } from './secrets';
import { buildSsc } from './ssc';
import { buildVuln } from './vuln';

const BUILDERS: Readonly<Record<WizQueryTypeId, (node: WizNode) => LegacyFinding>> = {
  issues: buildIssue,
  configurationFindings: buildConfig,
  vulnerabilityFindings: buildVuln,
  hostConfigurationRuleAssessments: buildHostConfig,
  dataFindingsV2: buildData,
  secretInstances: buildSecret,
  excessiveAccessFindings: buildExcessiveAccess,
  networkExposures: buildNetworkExposure,
  inventoryFindings: buildInventory,
  endOfLifeFindings: buildEndOfLife,
  softwareSupplyChainFindings: buildSsc,
  malwareFindings: buildMalware,
};

/** The legacy `import*Finding` of a query type (an unknown type falls back to the issue builder, like the legacy `importers[qt] || importIssueFinding`). */
export function buildSingle(queryType: WizQueryTypeId, node: WizNode, _ctx: BuildContext): LegacyFinding {
  void _ctx;
  return (BUILDERS[queryType] ?? buildIssue)(node);
}
