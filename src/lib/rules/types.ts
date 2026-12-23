export type RuleSeverityType = "ERROR" | "WARNING" | "INFO";

export type RuleCategoryType =
  | "REQUIRED_FIELD"
  | "TITLE_FORMAT"
  | "DESCRIPTION_FORMAT"
  | "ACCEPTANCE_CRITERIA"
  | "ESTIMATION"
  | "PRIORITY"
  | "HIERARCHY"
  | "DUPLICATE_DETECTION"
  | "TAGS";

export interface ValidationRuleConfig {
  id?: string;
  code: string;
  name: string;
  description: string;
  category: RuleCategoryType;
  handlerKey: string;
  azureProjectId?: string | null;
  applicableWorkItemTypes: string[];
  enabled: boolean;
  severity: RuleSeverityType;
  weight: number;
  parameters: Record<string, unknown>;
  version: number;
}

export interface EvaluatableWorkItem {
  externalId?: number | null;
  proposedId?: string | null;
  tempKey?: string | null;
  workItemType: string;
  title: string;
  description?: string | null;
  acceptanceCriteria?: string | null;
  priority?: number | null;
  storyPoints?: number | null;
  effort?: number | null;
  assignedTo?: string | null;
  areaPath?: string | null;
  iterationPath?: string | null;
  tags?: string[];
  parentId?: number | null;
  parentWorkItemType?: string | null;
  hasParent?: boolean;
  customFields?: Record<string, unknown>;
}

export interface DuplicateCandidate {
  externalId?: number | null;
  proposedId?: string | null;
  workItemType: string;
  title: string;
  state?: string;
  tags?: string[];
}

export interface DuplicateMatch {
  externalId?: number | null;
  proposedId?: string | null;
  workItemType: string;
  title: string;
  similarity: number;
  matchedTokens: string[];
  matchedTags?: string[];
}

export interface RuleIssueOutput {
  ruleId?: string;
  ruleCode: string;
  ruleName: string;
  category: RuleCategoryType;
  severity: RuleSeverityType;
  field?: string;
  message: string;
  remediationHint?: string;
  weight: number;
}

export interface EvaluationContext {
  candidatesForDuplicateCheck: DuplicateCandidate[];
  projectRequiredFields?: string[];
}

export interface EvaluationReport {
  qualityScore: number;
  passedCount: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  duplicateCount: number;
  issues: RuleIssueOutput[];
  duplicateMatches: DuplicateMatch[];
  ruleVersionsSnapshot: Array<{
    ruleId?: string;
    code: string;
    version: number;
    severity: RuleSeverityType;
  }>;
}

export type RuleHandlerFn = (
  item: EvaluatableWorkItem,
  params: Record<string, unknown>,
  context: EvaluationContext
) => {
  passed: boolean;
  field?: string;
  message?: string;
  remediationHint?: string;
  duplicates?: DuplicateMatch[];
};
