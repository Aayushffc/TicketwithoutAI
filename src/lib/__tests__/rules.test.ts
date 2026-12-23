import { describe, expect, it } from "vitest";
import { evaluateWorkItem } from "@/lib/rules/evaluator";
import {
  computeTokenSimilarity,
  findPotentialDuplicates,
  normalizeTitle,
} from "@/lib/rules/duplicates";
import type { ValidationRuleConfig } from "@/lib/rules/types";

const BASE_RULES: ValidationRuleConfig[] = [
  {
    code: "REQ_FIELDS",
    name: "Required Fields",
    description: "Title, description, areaPath required",
    category: "REQUIRED_FIELD",
    handlerKey: "REQUIRED_FIELDS",
    applicableWorkItemTypes: ["*"],
    enabled: true,
    severity: "ERROR",
    weight: 20,
    parameters: { fields: ["title", "description", "areaPath"] },
    version: 1,
  },
  {
    code: "AC_GWT",
    name: "Given/When/Then AC",
    description: "Must use Given/When/Then",
    category: "ACCEPTANCE_CRITERIA",
    handlerKey: "ACCEPTANCE_CRITERIA_FORMAT",
    applicableWorkItemTypes: ["User Story"],
    enabled: true,
    severity: "ERROR",
    weight: 25,
    parameters: { format: "GIVEN_WHEN_THEN", minLength: 25 },
    version: 1,
  },
  {
    code: "DESC_QUALITY",
    name: "Description Quality",
    description: "No placeholders",
    category: "DESCRIPTION_FORMAT",
    handlerKey: "DESCRIPTION_FORMAT",
    applicableWorkItemTypes: ["*"],
    enabled: true,
    severity: "ERROR",
    weight: 15,
    parameters: { minLength: 30 },
    version: 1,
  },
  {
    code: "EST_FIB",
    name: "Story Points Fibonacci",
    description: "Fibonacci points required",
    category: "ESTIMATION",
    handlerKey: "ESTIMATION_BOUNDS",
    applicableWorkItemTypes: ["User Story"],
    enabled: true,
    severity: "WARNING",
    weight: 10,
    parameters: {
      field: "storyPoints",
      required: true,
      min: 1,
      max: 13,
      allowedValues: [1, 2, 3, 5, 8, 13],
    },
    version: 1,
  },
  {
    code: "DUP_CHECK",
    name: "Duplicate Check",
    description: "Detect duplicates >= 0.65",
    category: "DUPLICATE_DETECTION",
    handlerKey: "DUPLICATE_DETECTION",
    applicableWorkItemTypes: ["*"],
    enabled: true,
    severity: "WARNING",
    weight: 10,
    parameters: { threshold: 0.65 },
    version: 1,
  },
];

describe("Deterministic Duplicate Detection", () => {
  it("normalizes bracket prefixes and punctuation deterministically", () => {
    expect(normalizeTitle("[Bug] Fix OAuth-Token Rotation! (Gateway)")).toBe(
      "fix oauth token rotation gateway"
    );
  });

  it("detects near-duplicate titles above configured threshold", () => {
    const sim = computeTokenSimilarity(
      "Implement OAuth token rotation and audit logging for API gateway",
      "OAuth token rotation & audit logging on gateway"
    );
    expect(sim.similarity).toBeGreaterThanOrEqual(0.65);
    expect(sim.matchedTokens).toContain("oauth");
    expect(sim.matchedTokens).toContain("rotation");

    const matches = findPotentialDuplicates(
      "Implement OAuth token rotation and audit logging for API gateway",
      [
        {
          externalId: 1002,
          workItemType: "User Story",
          title: "Implement OAuth token rotation and audit logging for API gateway",
        },
        {
          externalId: 1003,
          workItemType: "User Story",
          title: "OAuth token rotation & audit logging on gateway",
        },
        {
          externalId: 1009,
          workItemType: "Bug",
          title: "Fix CSS alignment on footer",
        },
      ],
      { threshold: 0.65, excludeExternalId: 1002 }
    );

    expect(matches).toHaveLength(1);
    expect(matches[0].externalId).toBe(1003);
  });
});

describe("Deterministic Rule Engine Evaluator", () => {
  it("scores a fully compliant User Story at 100", () => {
    const report = evaluateWorkItem(
      {
        externalId: 101,
        workItemType: "User Story",
        title: "Enforce deterministic HMAC webhook validation",
        description:
          "Validate incoming webhook signatures using SHA-256 and reject expired timestamps.",
        acceptanceCriteria:
          "Given a signed webhook payload, When received within 300 seconds, Then return HTTP 202.",
        storyPoints: 5,
        areaPath: "Core\\API",
      },
      BASE_RULES,
      { candidatesForDuplicateCheck: [] }
    );

    expect(report.qualityScore).toBe(100);
    expect(report.errorCount).toBe(0);
    expect(report.warningCount).toBe(0);
    expect(report.passedCount).toBe(5);
  });

  it("flags placeholder descriptions, missing Given/When/Then, and non-Fibonacci estimates", () => {
    const report = evaluateWorkItem(
      {
        externalId: 102,
        workItemType: "User Story",
        title: "Configure webhook retries",
        description: "TBD - add details later for webhook retries in gateway service.",
        acceptanceCriteria: "It should work properly on retry.",
        storyPoints: 4, // Not Fibonacci
        areaPath: "Core\\API",
      },
      BASE_RULES,
      { candidatesForDuplicateCheck: [] }
    );

    expect(report.errorCount).toBe(2); // DESC_QUALITY + AC_GWT
    expect(report.warningCount).toBe(1); // EST_FIB
    expect(report.qualityScore).toBe(100 - 15 - 25 - Math.round(10 * 0.5));
    expect(report.issues.map((i) => i.ruleCode)).toEqual(
      expect.arrayContaining(["DESC_QUALITY", "AC_GWT", "EST_FIB"])
    );
  });

  it("rejects generic non-verifiable acceptance criteria phrases", () => {
    const report = evaluateWorkItem(
      {
        externalId: 103,
        workItemType: "User Story",
        title: "Verify generic AC rejection",
        description:
          "Ensure acceptance criteria validator rejects vague phrases even if Given/When/Then keywords appear.",
        acceptanceCriteria:
          "Given an authenticated user, When they click save, Then the system should work properly and give a good experience.",
        storyPoints: 3,
        areaPath: "Core\\API",
      },
      BASE_RULES,
      { candidatesForDuplicateCheck: [] }
    );

    expect(report.errorCount).toBe(1);
    expect(report.issues[0].ruleCode).toBe("AC_GWT");
    expect(report.issues[0].message).toContain("generic statement");
  });
});
