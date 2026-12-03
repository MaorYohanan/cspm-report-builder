/**
 * Typed views of the RAW Wiz nodes, one per query type. The field lists are copied from the GraphQL queries in
 * `backend/graphql/queries.py` (a contract test, `lib/wiz/nodes.contract.test.ts`, parses that file and fails when a node, a type here or a
 * fixture drifts from it). Every field is optional and nullable on purpose: Wiz sends `null` for many of them and a relay may omit one.
 * `WizNode` (types.ts) is the loose type the pipeline passes around; narrow with these only where a field is read.
 */
type Nullable<T> = T | null | undefined;

export interface WizCloudAccountRef {
  id?: Nullable<string>;
  name?: Nullable<string>;
  cloudProvider?: Nullable<string>;
  externalId?: Nullable<string>;
}
export interface WizNamed {
  id?: Nullable<string>;
  name?: Nullable<string>;
}

export interface WizIssueNode {
  id?: Nullable<string>;
  control?: Nullable<WizNamed>;
  sourceRules?: Nullable<Array<{ id?: Nullable<string>; name?: Nullable<string>; description?: Nullable<string> }>>;
  severity?: Nullable<string>;
  status?: Nullable<string>;
  description?: Nullable<string>;
  projects?: Nullable<WizNamed[]>;
  cloudAccounts?: Nullable<WizCloudAccountRef[]>;
  entitySnapshot?: Nullable<{
    name?: Nullable<string>;
    type?: Nullable<string>;
    cloudPlatform?: Nullable<string>;
    region?: Nullable<string>;
    subscriptionName?: Nullable<string>;
    subscriptionExternalId?: Nullable<string>;
    nativeType?: Nullable<string>;
    tags?: Nullable<unknown>;
    providerId?: Nullable<string>;
    kubernetesNamespaceName?: Nullable<string>;
  }>;
  notes?: Nullable<Array<{ text?: Nullable<string> }>>;
  createdAt?: Nullable<string>;
  updatedAt?: Nullable<string>;
}

export interface WizConfigurationFindingNode {
  id?: Nullable<string>;
  name?: Nullable<string>;
  severity?: Nullable<string>;
  result?: Nullable<string>;
  status?: Nullable<string>;
  rule?: Nullable<{ id?: Nullable<string>; name?: Nullable<string>; shortId?: Nullable<string>; description?: Nullable<string>; remediationInstructions?: Nullable<string> }>;
  resource?: Nullable<{
    name?: Nullable<string>;
    type?: Nullable<string>;
    region?: Nullable<string>;
    nativeType?: Nullable<string>;
    providerId?: Nullable<string>;
    subscription?: Nullable<WizCloudAccountRef>;
  }>;
  securitySubCategories?: Nullable<Array<{ title?: Nullable<string>; category?: Nullable<{ name?: Nullable<string> }> }>>;
  analyzedAt?: Nullable<string>;
}

export interface WizVulnerableAsset {
  name?: Nullable<string>;
  type?: Nullable<string>;
  subscriptionName?: Nullable<string>;
  subscriptionExternalId?: Nullable<string>;
}
/** `vulnerabilityFindings` and `endOfLifeFindings` (the latter is the same query with `isEndOfLife`). */
export interface WizVulnerabilityNode {
  id?: Nullable<string>;
  name?: Nullable<string>;
  severity?: Nullable<string>;
  score?: Nullable<number>;
  CVEDescription?: Nullable<string>;
  hasExploit?: Nullable<boolean>;
  hasFix?: Nullable<boolean>;
  fixedVersion?: Nullable<string>;
  version?: Nullable<string>;
  remediation?: Nullable<string>;
  description?: Nullable<string>;
  detailedName?: Nullable<string>;
  status?: Nullable<string>;
  projects?: Nullable<Array<{ name?: Nullable<string> }>>;
  vulnerableAsset?: Nullable<WizVulnerableAsset>;
  firstDetectedAt?: Nullable<string>;
  lastDetectedAt?: Nullable<string>;
}

export interface WizHostConfigNode {
  id?: Nullable<string>;
  severity?: Nullable<string>;
  result?: Nullable<string>;
  status?: Nullable<string>;
  rule?: Nullable<{ id?: Nullable<string>; name?: Nullable<string>; description?: Nullable<string>; remediationInstructions?: Nullable<string> }>;
  resource?: Nullable<{ name?: Nullable<string>; nativeType?: Nullable<string>; region?: Nullable<string>; cloudPlatform?: Nullable<string>; subscription?: Nullable<WizCloudAccountRef> }>;
}

export interface WizDataFindingNode {
  id?: Nullable<string>;
  name?: Nullable<string>;
  severity?: Nullable<string>;
  status?: Nullable<string>;
  dataClassifier?: Nullable<{ name?: Nullable<string>; category?: Nullable<string> }>;
  graphEntity?: Nullable<{ name?: Nullable<string>; type?: Nullable<string> }>;
  cloudAccount?: Nullable<WizCloudAccountRef>;
}

export interface WizSecretInstanceNode {
  id?: Nullable<string>;
  name?: Nullable<string>;
  severity?: Nullable<string>;
  status?: Nullable<string>;
  type?: Nullable<string>;
  path?: Nullable<string>;
  rule?: Nullable<{ name?: Nullable<string> }>;
  resource?: Nullable<{ id?: Nullable<string>; name?: Nullable<string>; nativeType?: Nullable<string>; region?: Nullable<string>; cloudPlatform?: Nullable<string>; cloudAccount?: Nullable<{ name?: Nullable<string>; externalId?: Nullable<string> }> }>;
}

export interface WizExcessiveAccessNode {
  id?: Nullable<string>;
  name?: Nullable<string>;
  severity?: Nullable<string>;
  status?: Nullable<string>;
  cloudPlatform?: Nullable<string>;
  description?: Nullable<string>;
  /** DELETE_PRINCIPAL | DETACH_POLICY | REPLACE_POLICY (the built-in filter reads it). */
  remediationType?: Nullable<string>;
  remediationInstructions?: Nullable<string>;
  projects?: Nullable<Array<{ name?: Nullable<string> }>>;
  principal?: Nullable<{ graphEntity?: Nullable<{ name?: Nullable<string>; type?: Nullable<string> }>; cloudAccount?: Nullable<{ name?: Nullable<string>; externalId?: Nullable<string> }> }>;
}

export interface WizNetworkExposureNode {
  id?: Nullable<string>;
  sourceIpRange?: Nullable<string>;
  portRange?: Nullable<string>;
  type?: Nullable<string>;
  exposedEntity?: Nullable<{ name?: Nullable<string>; type?: Nullable<string> }>;
}

export interface WizInventoryFindingNode {
  id?: Nullable<string>;
  severity?: Nullable<string>;
  status?: Nullable<string>;
  rule?: Nullable<{ id?: Nullable<string>; name?: Nullable<string>; description?: Nullable<string> }>;
  resource?: Nullable<{ name?: Nullable<string>; nativeType?: Nullable<string>; region?: Nullable<string>; cloudPlatform?: Nullable<string>; cloudAccount?: Nullable<WizCloudAccountRef> }>;
}

export interface WizMalwareNode {
  id?: Nullable<string>;
  name?: Nullable<string>;
  severity?: Nullable<string>;
  status?: Nullable<string>;
  classification?: Nullable<{ familyName?: Nullable<string>; type?: Nullable<string>; platform?: Nullable<string> }>;
  confidenceLevel?: Nullable<string>;
  detectionType?: Nullable<string>;
  description?: Nullable<string>;
  fileDetails?: Nullable<{ path?: Nullable<string>; fileSizeBytes?: Nullable<number> }>;
  md5?: Nullable<string>;
  sha256?: Nullable<string>;
  resource?: Nullable<{ name?: Nullable<string>; type?: Nullable<string>; nativeType?: Nullable<string>; cloudPlatform?: Nullable<string>; cloudAccount?: Nullable<WizCloudAccountRef> }>;
  projects?: Nullable<Array<{ name?: Nullable<string> }>>;
  createdAt?: Nullable<string>;
}

/** Aliased in the query (`packageName: componentName`): the node carries the alias, never `componentName`. */
export interface WizSoftwareSupplyChainNode {
  id?: Nullable<string>;
  severity?: Nullable<string>;
  status?: Nullable<string>;
  name?: Nullable<string>;
  packageName?: Nullable<string>;
  packageVersion?: Nullable<string>;
  resource?: Nullable<{ id?: Nullable<string>; type?: Nullable<string>; name?: Nullable<string>; subscription?: Nullable<{ name?: Nullable<string>; externalId?: Nullable<string>; cloudProvider?: Nullable<string> }> }>;
}

/** Query type -> node view (the `endOfLifeFindings` nodes are vulnerability nodes). */
export interface WizNodeByType {
  issues: WizIssueNode;
  configurationFindings: WizConfigurationFindingNode;
  vulnerabilityFindings: WizVulnerabilityNode;
  hostConfigurationRuleAssessments: WizHostConfigNode;
  dataFindingsV2: WizDataFindingNode;
  secretInstances: WizSecretInstanceNode;
  excessiveAccessFindings: WizExcessiveAccessNode;
  networkExposures: WizNetworkExposureNode;
  inventoryFindings: WizInventoryFindingNode;
  endOfLifeFindings: WizVulnerabilityNode;
  softwareSupplyChainFindings: WizSoftwareSupplyChainNode;
  malwareFindings: WizMalwareNode;
}
