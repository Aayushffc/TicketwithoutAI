import { RULE_HANDLERS } from "./registry";
import {
  DuplicateMatch,
  EvaluatableWorkItem,
  EvaluationContext,
  EvaluationReport,
  RuleIssueOutput,
  ValidationRuleConfig,
} from "./types";

function ruleAppliesToWorkItem(
  rule: ValidationRuleConfig,
  workItemType: string,
  azureProjectId?: string
): boolean {
  if (!rule.enabled) return false;
  if (rule.azureProjectId && azureProjectId && rule.azureProjectId !== azureProjectId) {
    return false;
  }
  const types = rule.applicableWorkItemTypes;
  if (!types || types.length === 0 || types.includes("*")) return true;
  return types.some((t) => t.toLowerCase() === workItemType.toLowerCase());
}

export function evaluateWorkItem(
  item: EvaluatableWorkItem,
  rules: ValidationRuleConfig[],
  context: EvaluationContext,
  azureProjectId?: string
): EvaluationReport {
  const activeRules = rules.filter((r) =>
    ruleAppliesToWorkItem(r, item.workItemType, azureProjectId)
  );

  const issues: RuleIssueOutput[] = [];
  const duplicateMap = new Map<string, DuplicateMatch>();
  let passedCount = 0;
  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  let totalDeductions = 0;

  for (const rule of activeRules) {
    const handler = RULE_HANDLERS[rule.handlerKey];
    if (!handler) {
      // Unregistered handler keys are never dynamically executed
      continue;
    }

    const result = handler(item, rule.parameters ?? {}, context);

    if (result.duplicates && result.duplicates.length > 0) {
      for (const dup of result.duplicates) {
        const key = `${dup.externalId ?? ""}:${dup.proposedId ?? ""}:${dup.title}`;
        if (!duplicateMap.has(key)) {
          duplicateMap.set(key, dup);
        }
      }
    }

    if (result.passed) {
      passedCount++;
      continue;
    }

    if (rule.severity === "ERROR") {
      errorCount++;
      totalDeductions += rule.weight;
    } else if (rule.severity === "WARNING") {
      warningCount++;
      totalDeductions += Math.round(rule.weight * 0.5);
    } else {
      infoCount++;
      totalDeductions += Math.round(rule.weight * 0.15);
    }

    issues.push({
      ruleId: rule.id,
      ruleCode: rule.code,
      ruleName: rule.name,
      category: rule.category,
      severity: rule.severity,
      field: result.field,
      message: result.message ?? `Rule "${rule.name}" failed.`,
      remediationHint: result.remediationHint,
      weight: rule.weight,
    });
  }

  const qualityScore = Math.max(0, Math.min(100, 100 - totalDeductions));
  const duplicateMatches = Array.from(duplicateMap.values()).sort(
    (a, b) => b.similarity - a.similarity
  );

  return {
    qualityScore,
    passedCount,
    errorCount,
    warningCount,
    infoCount,
    duplicateCount: duplicateMatches.length,
    issues,
    duplicateMatches,
    ruleVersionsSnapshot: activeRules.map((r) => ({
      ruleId: r.id,
      code: r.code,
      version: r.version,
      severity: r.severity,
    })),
  };
}
