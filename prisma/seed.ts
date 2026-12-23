import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { syncEnvAzureConnection } from "../src/lib/azure/env-connection";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding clean Engineering Operations Platform...");

  // 1. Local Engineering Users (Basic Login)
  const defaultPasswordHash = await bcrypt.hash("EngOps!2026", 10);
  const seedUsers = [
    { email: "admin@engops.local", name: "Alex Morgan" },
    { email: "manager@engops.local", name: "Priya Nair" },
    { email: "pm@engops.local", name: "Jordan Lee" },
    { email: "dev@engops.local", name: "Sam Rivera" },
  ];

  for (const u of seedUsers) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name, isActive: true },
      create: {
        email: u.email,
        name: u.name,
        passwordHash: defaultPasswordHash,
        isActive: true,
      },
    });
  }

  // 2. Connect Live Azure DevOps Organization from .env if configured
  if (process.env.AZURE_DEVOPS_ORG && process.env.AZURE_DEVOPS_PAT) {
    try {
      const synced = await syncEnvAzureConnection();
      console.log(
        `Synced ${synced.projectCount} live project(s) from ${synced.connection.organizationName}.`
      );
    } catch (err) {
      console.warn(
        "Warning: Could not auto-sync Azure DevOps org from .env during seed:",
        err instanceof Error ? err.message : err
      );
    }
  }

  // 3. Configurable Ticket Templates (All 9 Work Item Types)
  const templateDefinitions = [
    {
      name: "Standard Epic Template",
      workItemType: "Epic",
      titleStructure: "[Epic] {{title}}",
      descriptionStructure:
        "## Business Objective\n{{businessObjective}}\n\n## Scope\n{{scope}}\n\n## Out of Scope\n{{outOfScope}}\n\n## Target Release\n{{targetRelease}}",
      acceptanceCriteriaFormat: "NUMBERED",
      acceptanceCriteriaBoilerplate:
        "1. All child Features linked to {{requirementCode}} pass validation.\n2. Target release {{targetRelease}} milestones verified.",
      defaultPriority: 1,
      estimationRequired: false,
      estimationField: "effort",
      minEstimate: 8,
      maxEstimate: 55,
      defaultTagsJson: ["epic", "eng-ops"],
      allowedParentsJson: [],
      allowedChildrenJson: ["Feature"],
    },
    {
      name: "Standard Feature Template",
      workItemType: "Feature",
      titleStructure: "[Feature] {{title}}",
      descriptionStructure:
        "## Feature Summary\n{{description}}\n\n## Business Objective\n{{businessObjective}}\n\n## Expected Behaviour\n{{expectedBehaviour}}\n\n## Scope\n{{scope}}",
      acceptanceCriteriaFormat: "GIVEN_WHEN_THEN",
      acceptanceCriteriaBoilerplate: "",
      defaultPriority: 2,
      estimationRequired: false,
      estimationField: "effort",
      minEstimate: 3,
      maxEstimate: 34,
      defaultTagsJson: ["feature", "eng-ops"],
      allowedParentsJson: ["Epic"],
      allowedChildrenJson: ["User Story", "Product Backlog Item", "Bug"],
    },
    {
      name: "Standard User Story Template",
      workItemType: "User Story",
      titleStructure: "{{title}}",
      descriptionStructure:
        "## Context & Description\n{{description}}\n\n## Business Objective\n{{businessObjective}}\n\n## Expected Behaviour\n{{expectedBehaviour}}\n\n## In Scope\n{{scope}}\n\n## Out of Scope\n{{outOfScope}}",
      acceptanceCriteriaFormat: "GIVEN_WHEN_THEN",
      acceptanceCriteriaBoilerplate: "",
      defaultPriority: 2,
      estimationRequired: true,
      estimationField: "storyPoints",
      minEstimate: 1,
      maxEstimate: 13,
      defaultTagsJson: ["user-story", "eng-ops"],
      allowedParentsJson: ["Feature", "Epic"],
      allowedChildrenJson: ["Task", "QA Task"],
    },
    {
      name: "Standard Product Backlog Item Template",
      workItemType: "Product Backlog Item",
      titleStructure: "[PBI] {{title}}",
      descriptionStructure:
        "## Backlog Context\n{{description}}\n\n## Business Objective\n{{businessObjective}}\n\n## Expected Behaviour\n{{expectedBehaviour}}\n\n## Scope\n{{scope}}",
      acceptanceCriteriaFormat: "GIVEN_WHEN_THEN",
      acceptanceCriteriaBoilerplate: "",
      defaultPriority: 2,
      estimationRequired: true,
      estimationField: "effort",
      minEstimate: 1,
      maxEstimate: 13,
      defaultTagsJson: ["pbi", "eng-ops"],
      allowedParentsJson: ["Feature", "Epic"],
      allowedChildrenJson: ["Task", "QA Task"],
    },
    {
      name: "Engineering Task Template",
      workItemType: "Task",
      titleStructure: "[Task] {{title}}",
      descriptionStructure:
        "## Engineering Task\n{{itemNotes}}\n\n## Parent Requirement Context\n{{description}}\n\n## Expected Outcome\n{{expectedBehaviour}}",
      acceptanceCriteriaFormat: "CHECKLIST",
      acceptanceCriteriaBoilerplate:
        "- [ ] Implementation verified with deterministic unit tests\n- [ ] Peer code review completed",
      defaultPriority: 2,
      estimationRequired: false,
      estimationField: "effort",
      minEstimate: 0.5,
      maxEstimate: 16,
      defaultTagsJson: ["task", "eng-ops"],
      allowedParentsJson: ["User Story", "Product Backlog Item", "Bug"],
      allowedChildrenJson: [],
    },
    {
      name: "Defect / Bug Template",
      workItemType: "Bug",
      titleStructure: "[Bug] {{title}}",
      descriptionStructure:
        "## Defect Description\n{{description}}\n\n## Expected Behaviour\n{{expectedBehaviour}}\n\n## Scope & Impact\n{{scope}}",
      acceptanceCriteriaFormat: "GIVEN_WHEN_THEN",
      acceptanceCriteriaBoilerplate: "",
      defaultPriority: 1,
      estimationRequired: true,
      estimationField: "storyPoints",
      minEstimate: 1,
      maxEstimate: 8,
      defaultTagsJson: ["bug", "eng-ops"],
      allowedParentsJson: ["Feature", "Epic"],
      allowedChildrenJson: ["Task", "QA Task"],
    },
    {
      name: "QA Verification Task Template",
      workItemType: "QA Task",
      titleStructure: "[QA] {{title}}",
      descriptionStructure:
        "## QA Verification Scope\n{{itemNotes}}\n\n## Expected System Behaviour\n{{expectedBehaviour}}\n\n## Requirement Scope\n{{scope}}",
      acceptanceCriteriaFormat: "CHECKLIST",
      acceptanceCriteriaBoilerplate:
        "- [ ] Test cases executed against staging environment\n- [ ] Regression suite passed with zero blockers",
      defaultPriority: 2,
      estimationRequired: false,
      estimationField: "effort",
      minEstimate: 0.5,
      maxEstimate: 16,
      defaultTagsJson: ["qa", "verification", "eng-ops"],
      allowedParentsJson: ["User Story", "Product Backlog Item", "Bug"],
      allowedChildrenJson: [],
    },
    {
      name: "Technical Debt Template",
      workItemType: "Technical Debt",
      titleStructure: "[TechDebt] {{title}}",
      descriptionStructure:
        "## Technical Debt Summary\n{{description}}\n\n## Architectural Objective\n{{businessObjective}}\n\n## Target Refactoring Scope\n{{scope}}",
      acceptanceCriteriaFormat: "NUMBERED",
      acceptanceCriteriaBoilerplate: "",
      defaultPriority: 3,
      estimationRequired: true,
      estimationField: "storyPoints",
      minEstimate: 1,
      maxEstimate: 13,
      defaultTagsJson: ["tech-debt", "eng-ops"],
      allowedParentsJson: ["Feature", "Epic"],
      allowedChildrenJson: ["Task", "QA Task"],
    },
    {
      name: "Platform Enhancement Template",
      workItemType: "Enhancement",
      titleStructure: "[Enhancement] {{title}}",
      descriptionStructure:
        "## Enhancement Overview\n{{description}}\n\n## Business Objective\n{{businessObjective}}\n\n## Expected Behaviour\n{{expectedBehaviour}}",
      acceptanceCriteriaFormat: "GIVEN_WHEN_THEN",
      acceptanceCriteriaBoilerplate: "",
      defaultPriority: 2,
      estimationRequired: true,
      estimationField: "storyPoints",
      minEstimate: 1,
      maxEstimate: 13,
      defaultTagsJson: ["enhancement", "eng-ops"],
      allowedParentsJson: ["Feature", "Epic"],
      allowedChildrenJson: ["Task", "QA Task"],
    },
  ];

  for (const tpl of templateDefinitions) {
    const existing = await prisma.ticketTemplate.findFirst({
      where: { workItemType: tpl.workItemType, azureProjectId: null, isDefault: true },
    });
    if (!existing) {
      await prisma.ticketTemplate.create({
        data: {
          ...tpl,
          version: 1,
          isActive: true,
          isDefault: true,
        },
      });
    }
  }

  // 4. Deterministic Validation Rules
  const rulesSeed = [
    {
      code: "RULE_REQUIRED_CORE_FIELDS",
      name: "Core Work Item Fields Required",
      description: "Ensures Title, Description, and Area Path are populated on every work item.",
      category: "REQUIRED_FIELD" as const,
      handlerKey: "REQUIRED_FIELDS",
      applicableWorkItemTypesJson: ["*"],
      enabled: true,
      severity: "ERROR" as const,
      weight: 18,
      parametersJson: { fields: ["title", "description", "areaPath"] },
    },
    {
      code: "RULE_TITLE_STANDARDS",
      name: "Title Length & Placeholder Check",
      description: "Requires descriptive titles (10–140 chars) without TBD/TODO/WIP placeholders.",
      category: "TITLE_FORMAT" as const,
      handlerKey: "TITLE_FORMAT",
      applicableWorkItemTypesJson: ["*"],
      enabled: true,
      severity: "ERROR" as const,
      weight: 15,
      parametersJson: { minLength: 10, maxLength: 140 },
    },
    {
      code: "RULE_DESCRIPTION_QUALITY",
      name: "Description Completeness & Anti-Placeholder",
      description: "Requires at least 40 characters of meaningful context without unresolved placeholders.",
      category: "DESCRIPTION_FORMAT" as const,
      handlerKey: "DESCRIPTION_FORMAT",
      applicableWorkItemTypesJson: ["*"],
      enabled: true,
      severity: "ERROR" as const,
      weight: 15,
      parametersJson: { minLength: 40 },
    },
    {
      code: "RULE_AC_GIVEN_WHEN_THEN",
      name: "Acceptance Criteria (Given/When/Then)",
      description: "Requires verifiable Given/When/Then acceptance criteria on delivery work items.",
      category: "ACCEPTANCE_CRITERIA" as const,
      handlerKey: "ACCEPTANCE_CRITERIA_FORMAT",
      applicableWorkItemTypesJson: [
        "User Story",
        "Product Backlog Item",
        "Bug",
        "Enhancement",
      ],
      enabled: true,
      severity: "ERROR" as const,
      weight: 22,
      parametersJson: { format: "GIVEN_WHEN_THEN", minLength: 25 },
    },
    {
      code: "RULE_STORY_POINTS_BOUNDS",
      name: "Story Point Estimation Required",
      description: "Requires Fibonacci story point estimates (1–13) for sprint-ready stories and bugs.",
      category: "ESTIMATION" as const,
      handlerKey: "ESTIMATION_BOUNDS",
      applicableWorkItemTypesJson: ["User Story", "Bug", "Technical Debt", "Enhancement"],
      enabled: true,
      severity: "WARNING" as const,
      weight: 12,
      parametersJson: {
        field: "storyPoints",
        required: true,
        min: 1,
        max: 13,
        allowedValues: [1, 2, 3, 5, 8, 13],
      },
    },
    {
      code: "RULE_PRIORITY_RANGE",
      name: "Priority Range (1–4)",
      description: "Validates priority is set between 1 (Critical) and 4 (Low).",
      category: "PRIORITY" as const,
      handlerKey: "PRIORITY_RANGE",
      applicableWorkItemTypesJson: ["*"],
      enabled: true,
      severity: "WARNING" as const,
      weight: 8,
      parametersJson: { min: 1, max: 4 },
    },
    {
      code: "RULE_HIERARCHY_PARENT",
      name: "Parent Hierarchy Link Required",
      description: "Ensures Stories, Features, Tasks, and QA Tasks are linked to a parent work item.",
      category: "HIERARCHY" as const,
      handlerKey: "WORK_ITEM_HIERARCHY",
      applicableWorkItemTypesJson: ["Feature", "User Story", "Task", "QA Task"],
      enabled: true,
      severity: "WARNING" as const,
      weight: 10,
      parametersJson: { requireParent: true },
    },
    {
      code: "RULE_REQUIRED_TAGS",
      name: "Minimum Tagging Standard",
      description: "Requires at least 1 classification tag on each work item.",
      category: "TAGS" as const,
      handlerKey: "REQUIRED_TAGS",
      applicableWorkItemTypesJson: ["*"],
      enabled: true,
      severity: "INFO" as const,
      weight: 8,
      parametersJson: { minCount: 1 },
    },
    {
      code: "RULE_DUPLICATE_TITLE_DETECTOR",
      name: "Deterministic Duplicate Title Detector",
      description: "Detects potential duplicate tickets using normalized token Jaccard/Dice similarity >= 65%.",
      category: "DUPLICATE_DETECTION" as const,
      handlerKey: "DUPLICATE_DETECTION",
      applicableWorkItemTypesJson: ["*"],
      enabled: true,
      severity: "WARNING" as const,
      weight: 12,
      parametersJson: { threshold: 0.65 },
    },
  ];

  for (const r of rulesSeed) {
    await prisma.validationRule.upsert({
      where: { code: r.code },
      update: {},
      create: r,
    });
  }

  console.log("Clean seed completed successfully.");
}

main()
  .catch((err) => {
    console.error("Seed error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
