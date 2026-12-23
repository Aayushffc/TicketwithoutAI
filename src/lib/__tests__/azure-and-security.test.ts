import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, maskSecret } from "@/lib/security/encryption";
import { evaluateWorkItem } from "@/lib/rules/evaluator";
import { parseAzureWorkItemLink } from "@/lib/azure/env-connection";
import type { ValidationRuleConfig } from "@/lib/rules/types";

describe("Server-Side Credential Encryption", () => {
  it("encrypts and decrypts PAT secrets cleanly with AES-256-GCM", () => {
    process.env.ENCRYPTION_SECRET =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const original = "azdo-pat-sample-secret-token-9988";
    const encrypted = encryptSecret(original);

    expect(encrypted).not.toContain(original);
    expect(encrypted.split(":")).toHaveLength(3);
    expect(decryptSecret(encrypted)).toBe(original);
    expect(maskSecret(original)).toBe("••••••9988");
  });
});

describe("Additional Rule Handlers (Checklist, Numbered AC, Hierarchy, Tags)", () => {
  const rules: ValidationRuleConfig[] = [
    {
      code: "AC_CHECKLIST",
      name: "Checklist AC",
      description: "Tasks require checklist AC",
      category: "ACCEPTANCE_CRITERIA",
      handlerKey: "ACCEPTANCE_CRITERIA_FORMAT",
      applicableWorkItemTypes: ["Task"],
      enabled: true,
      severity: "ERROR",
      weight: 20,
      parameters: { format: "CHECKLIST", minLength: 10 },
      version: 1,
    },
    {
      code: "HIERARCHY_TASK",
      name: "Task Parent",
      description: "Task must have parent User Story or Bug",
      category: "HIERARCHY",
      handlerKey: "WORK_ITEM_HIERARCHY",
      applicableWorkItemTypes: ["Task"],
      enabled: true,
      severity: "ERROR",
      weight: 20,
      parameters: {
        requireParent: true,
        allowedParentTypes: ["User Story", "Product Backlog Item", "Bug"],
      },
      version: 1,
    },
    {
      code: "TAGS_MIN",
      name: "Required Tags",
      description: "Requires eng-ops tag",
      category: "TAGS",
      handlerKey: "REQUIRED_TAGS",
      applicableWorkItemTypes: ["*"],
      enabled: true,
      severity: "INFO",
      weight: 10,
      parameters: { minCount: 1, requiredTags: ["eng-ops"] },
      version: 1,
    },
  ];

  it("passes valid Task with checklist AC, valid parent type, and required tag", () => {
    const report = evaluateWorkItem(
      {
        workItemType: "Task",
        title: "Implement deterministic validator",
        acceptanceCriteria: "- [ ] Unit tests pass\n- [ ] Code review signed off",
        hasParent: true,
        parentWorkItemType: "User Story",
        tags: ["eng-ops", "backend"],
      },
      rules,
      { candidatesForDuplicateCheck: [] }
    );
    expect(report.qualityScore).toBe(100);
    expect(report.issues).toHaveLength(0);
  });

  it("flags invalid parent type and missing required tag", () => {
    const report = evaluateWorkItem(
      {
        workItemType: "Task",
        title: "Implement deterministic validator",
        acceptanceCriteria: "- [ ] Unit tests pass",
        hasParent: true,
        parentWorkItemType: "Epic",
        tags: ["backend"],
      },
      rules,
      { candidatesForDuplicateCheck: [] }
    );
    expect(report.errorCount).toBe(1);
    expect(report.infoCount).toBe(1);
    expect(report.issues.map((i) => i.ruleCode)).toEqual(
      expect.arrayContaining(["HIERARCHY_TASK", "TAGS_MIN"])
    );
  });
});

describe("Azure DevOps Link Parser", () => {
  it("parses dev.azure.com URLs, visualstudio.com URLs, and numeric IDs", () => {
    expect(
      parseAzureWorkItemLink(
        "https://dev.azure.com/MechlinTechno/EngOps-Test/_workitems/edit/42"
      )
    ).toEqual({
      organizationName: "MechlinTechno",
      projectName: "EngOps-Test",
      workItemId: 42,
    });

    expect(
      parseAzureWorkItemLink(
        "https://mechlintechno.visualstudio.com/HRMS/_workitems/edit/105"
      )
    ).toEqual({
      organizationName: "mechlintechno",
      projectName: "HRMS",
      workItemId: 105,
    });

    expect(parseAzureWorkItemLink("#789")).toEqual({ workItemId: 789 });
    expect(parseAzureWorkItemLink("invalid-link")).toBeNull();
  });
});
