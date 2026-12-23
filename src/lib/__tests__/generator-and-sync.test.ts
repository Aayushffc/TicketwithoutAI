import { describe, expect, it } from "vitest";
import { buildDeterministicProposals } from "@/lib/generator/engine";
import { renderTicketFromTemplate } from "@/lib/templates/renderer";
import {
  buildIdempotencyKey,
  resolveSupportedAzureWorkItemType,
  sortProposalsParentFirst,
} from "@/lib/sync/engine";
import { buildCsvDocument } from "@/lib/export/csv";

describe("Deterministic Ticket Templates & Generator", () => {
  const templates = {
    Epic: {
      id: "tpl-epic",
      name: "Epic",
      workItemType: "Epic",
      version: 1,
      titleStructure: "[Epic] {{title}}",
      descriptionStructure: "Objective: {{businessObjective}}\nScope: {{scope}}",
      acceptanceCriteriaFormat: "NUMBERED",
      acceptanceCriteriaBoilerplate: "1. {{requirementCode}} verified.",
      defaultPriority: 1,
      estimationRequired: false,
      estimationField: "effort",
      defaultTags: ["epic"],
    },
    Feature: {
      id: "tpl-feature",
      name: "Feature",
      workItemType: "Feature",
      version: 1,
      titleStructure: "[Feature] {{title}}",
      descriptionStructure: "Summary: {{description}}\nExpected: {{expectedBehaviour}}",
      acceptanceCriteriaFormat: "GIVEN_WHEN_THEN",
      defaultPriority: 2,
      estimationRequired: false,
      estimationField: "effort",
      defaultTags: ["feature"],
    },
    "User Story": {
      id: "tpl-story",
      name: "User Story",
      workItemType: "User Story",
      version: 2,
      titleStructure: "{{title}}",
      descriptionStructure: "Context: {{description}}\nExpected: {{expectedBehaviour}}",
      acceptanceCriteriaFormat: "GIVEN_WHEN_THEN",
      defaultPriority: 2,
      estimationRequired: true,
      estimationField: "storyPoints",
      defaultTags: ["user-story"],
    },
    Task: {
      id: "tpl-task",
      name: "Task",
      workItemType: "Task",
      version: 1,
      titleStructure: "[Task] {{title}}",
      descriptionStructure: "Task: {{itemNotes}}\nContext: {{description}}",
      acceptanceCriteriaFormat: "CHECKLIST",
      acceptanceCriteriaBoilerplate: "- [ ] Unit tests pass",
      defaultPriority: 2,
      estimationRequired: false,
      estimationField: "effort",
      defaultTags: ["task"],
    },
    "QA Task": {
      id: "tpl-qa",
      name: "QA Task",
      workItemType: "QA Task",
      version: 1,
      titleStructure: "[QA] {{title}}",
      descriptionStructure: "QA: {{itemNotes}}\nExpected: {{expectedBehaviour}}",
      acceptanceCriteriaFormat: "CHECKLIST",
      acceptanceCriteriaBoilerplate: "- [ ] Regression verified",
      defaultPriority: 2,
      estimationRequired: false,
      estimationField: "effort",
      defaultTags: ["qa"],
    },
  };

  it("renders template placeholders deterministically without inventing text", () => {
    const output = renderTicketFromTemplate(templates["User Story"], {
      requirementCode: "REQ-0042",
      requirementTitle: "Enforce Webhook Signature",
      requirementType: "Security",
      description: "Validate HMAC signatures on all webhook endpoints.",
      businessObjective: "Prevent spoofed CI triggers.",
      expectedBehaviour: "Reject invalid signatures with HTTP 401.",
      scope: "API Gateway",
      priority: 1,
      targetRelease: "2026.12",
      projectName: "Core-Platform",
      acceptanceCriteriaRows: [
        "Given an invalid signature, When POST /webhook is called, Then return 401.",
      ],
    });

    expect(output.title).toBe("Enforce Webhook Signature");
    expect(output.description).toContain("Validate HMAC signatures");
    expect(output.acceptanceCriteria).toContain("1. Given an invalid signature");
    expect(output.tags).toContain("REQ-0042");
    expect(output.tags).toContain("release:2026.12");
  });

  it("flags missing acceptance criteria, estimates, and task selections instead of inventing them", () => {
    const plan = buildDeterministicProposals({
      requirement: {
        code: "REQ-0042",
        title: "Enforce Webhook Signature",
        description: "Validate HMAC signatures on all webhook endpoints.",
        requirementType: "Security",
        businessObjective: "Prevent spoofed CI triggers.",
        expectedBehaviour: "Reject invalid signatures with HTTP 401.",
        scope: "API Gateway",
        priority: 1,
      },
      projectName: "Core-Platform",
      azureProjectId: "proj-1",
      strategy: "EPIC_FEATURE_STORY_TASK_QA",
      templatesByType: templates,
      rules: [],
      duplicateCandidates: [],
    });

    expect(plan.missingInputs.map((m) => m.key)).toEqual(
      expect.arrayContaining([
        "explicitAcceptanceCriteria",
        "explicitEstimates.storyPoints",
        "explicitTasks",
      ])
    );
  });

  it("builds full Epic -> Feature -> User Story -> Task -> QA Task hierarchy from explicit inputs", () => {
    const plan = buildDeterministicProposals({
      requirement: {
        code: "REQ-0042",
        title: "Enforce Webhook Signature",
        description: "Validate HMAC signatures on all webhook endpoints.",
        requirementType: "Security",
        businessObjective: "Prevent spoofed CI triggers.",
        expectedBehaviour: "Reject invalid signatures with HTTP 401.",
        scope: "API Gateway",
        priority: 1,
      },
      projectName: "Core-Platform",
      azureProjectId: "proj-1",
      strategy: "EPIC_FEATURE_STORY_TASK_QA",
      areaPath: "Core-Platform\\Gateway",
      iterationPath: "Core-Platform\\Sprint-24",
      explicitEstimates: { storyPoints: 5 },
      explicitAcceptanceCriteria: [
        "Given an invalid signature, When webhook arrives, Then return HTTP 401.",
      ],
      explicitTasks: [
        {
          workItemType: "Task",
          title: "Implement HMAC verification middleware",
          notes: "Constant-time comparison",
          effort: 4,
        },
        {
          workItemType: "QA Task",
          title: "Test invalid signature rejection",
          notes: "Run integration tests",
          effort: 2,
        },
      ],
      templatesByType: templates,
      rules: [],
      duplicateCandidates: [],
    });

    expect(plan.missingInputs).toHaveLength(0);
    expect(plan.items).toHaveLength(5);
    expect(plan.items.map((i) => i.workItemType)).toEqual([
      "Epic",
      "Feature",
      "User Story",
      "Task",
      "QA Task",
    ]);
    expect(plan.relationships).toHaveLength(4);
    expect(plan.templateVersionsSnapshot["User Story"].version).toBe(2);
  });

  it("auto-generates tasks, QA tasks, estimates, and Given/When/Then AC deterministically from templates when enabled", () => {
    const plan = buildDeterministicProposals({
      requirement: {
        code: "REQ-0099",
        title: "API Rate Limit Enforcement",
        description: "Enforce per-tenant rate limits across public endpoints.",
        requirementType: "Security / Platform",
        businessObjective: "Prevent burst abuse.",
        expectedBehaviour: "Return HTTP 429 with Retry-After header when quota exceeded.",
        scope: "API Gateway middleware; Redis token bucket; Audit log alerts",
        priority: 1,
      },
      projectName: "Core-Platform",
      azureProjectId: "proj-1",
      strategy: "STORY_TASK_QA",
      autoPopulateFromTemplates: true,
      templatesByType: templates,
      rules: [],
      duplicateCandidates: [],
    });

    expect(plan.missingInputs).toHaveLength(0);
    // 1 User Story + 3 scoped Tasks + 1 unit-test Task + 1 QA Task = 6 items
    expect(plan.items.length).toBeGreaterThanOrEqual(5);
    expect(plan.items[0].workItemType).toBe("User Story");
    expect(plan.items[0].storyPoints).toBe(5);
    expect(plan.items[0].acceptanceCriteria).toContain("Given");
    expect(plan.items.some((i) => i.workItemType === "Task")).toBe(true);
    expect(plan.items.some((i) => i.workItemType === "QA Task")).toBe(true);
  });
});

describe("Parent-First Topological Sync & Idempotency", () => {
  it("orders parents strictly before children regardless of input order", () => {
    const items = [
      { id: "qa", orderIndex: 0 },
      { id: "story", orderIndex: 1 },
      { id: "epic", orderIndex: 2 },
      { id: "feature", orderIndex: 3 },
      { id: "task", orderIndex: 4 },
    ];
    const edges = [
      { parentItemId: "epic", childItemId: "feature" },
      { parentItemId: "feature", childItemId: "story" },
      { parentItemId: "story", childItemId: "task" },
      { parentItemId: "story", childItemId: "qa" },
    ];

    const sorted = sortProposalsParentFirst(items, edges).map((i) => i.id);
    expect(sorted.indexOf("epic")).toBeLessThan(sorted.indexOf("feature"));
    expect(sorted.indexOf("feature")).toBeLessThan(sorted.indexOf("story"));
    expect(sorted.indexOf("story")).toBeLessThan(sorted.indexOf("task"));
    expect(sorted.indexOf("story")).toBeLessThan(sorted.indexOf("qa"));
  });

  it("produces deterministic idempotency keys per batch and proposal", () => {
    expect(buildIdempotencyKey("batch-1", "prop-9")).toBe("batch-1:prop-9");
  });

  it("escapes CSV cells cleanly for Excel export", () => {
    const csv = buildCsvDocument(
      ["Key", "Title"],
      [["ITEM-1", 'Fix "webhook", retry & sync']]
    );
    expect(csv).toBe('Key,Title\r\nITEM-1,"Fix ""webhook"", retry & sync"');
  });

  it("maps QA Task to Task when target Azure project uses standard Agile work item types", () => {
    const agileTypes = ["Bug", "Epic", "Feature", "Task", "User Story"];
    expect(resolveSupportedAzureWorkItemType("QA Task", agileTypes)).toBe("Task");
    expect(resolveSupportedAzureWorkItemType("User Story", agileTypes)).toBe("User Story");
    expect(resolveSupportedAzureWorkItemType("User Story", ["Epic", "Feature", "Product Backlog Item", "Task"])).toBe(
      "Product Backlog Item"
    );
  });
});
