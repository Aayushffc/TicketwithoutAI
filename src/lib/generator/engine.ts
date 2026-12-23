import { evaluateWorkItem } from "@/lib/rules/evaluator";
import { DuplicateCandidate, ValidationRuleConfig } from "@/lib/rules/types";
import { renderTicketFromTemplate } from "@/lib/templates/renderer";
import {
  deriveAcceptanceCriteriaFromRequirement,
  deriveDefaultStoryPoints,
  deriveTemplateTasksFromRequirement,
} from "./blueprints";

export type GenerationStrategy =
  | "EPIC_FEATURE_STORY_TASK_QA"
  | "FEATURE_STORY_TASK"
  | "STORY_TASK_QA"
  | "SINGLE_ITEM";

export interface GenerationTemplateInput {
  id: string;
  name: string;
  workItemType: string;
  version: number;
  titleStructure: string;
  descriptionStructure: string;
  acceptanceCriteriaFormat: string;
  acceptanceCriteriaBoilerplate?: string | null;
  defaultPriority: number;
  estimationRequired: boolean;
  estimationField: string;
  defaultTags: string[];
}

export interface UserTaskBreakdownSelection {
  tempKey?: string;
  workItemType: "Task" | "QA Task" | "User Story" | "Bug" | "Technical Debt" | "Enhancement";
  title: string;
  notes?: string;
  acceptanceCriteriaRows?: string[];
  storyPoints?: number | null;
  effort?: number | null;
  priority?: number;
  assignedTo?: string | null;
  parentTempKey?: string;
}

export interface GenerateProposalsInput {
  requirement: {
    code: string;
    title: string;
    description: string;
    requirementType: string;
    businessObjective: string;
    expectedBehaviour: string;
    scope: string;
    outOfScope?: string | null;
    priority: number;
    targetRelease?: string | null;
    additionalNotes?: string | null;
  };
  projectName: string;
  azureProjectId: string;
  strategy: GenerationStrategy;
  singleWorkItemType?: string;
  areaPath?: string | null;
  iterationPath?: string | null;
  // Explicit user-provided values (never guessed or invented)
  explicitEstimates?: {
    epicEffort?: number | null;
    featureEffort?: number | null;
    storyPoints?: number | null;
  };
  explicitAcceptanceCriteria?: string[];
  explicitStories?: Array<{
    title: string;
    notes?: string;
    storyPoints?: number | null;
    priority?: number;
    acceptanceCriteriaRows?: string[];
  }>;
  explicitTasks?: UserTaskBreakdownSelection[];
  autoPopulateFromTemplates?: boolean;
  templatesByType: Record<string, GenerationTemplateInput>;
  rules: ValidationRuleConfig[];
  duplicateCandidates: DuplicateCandidate[];
}

export interface MissingInputPrompt {
  key: string;
  field: string;
  workItemType: string;
  message: string;
  required: boolean;
}

export interface GeneratedProposalItem {
  tempKey: string;
  workItemType: string;
  title: string;
  description: string;
  acceptanceCriteria: string;
  priority: number;
  storyPoints: number | null;
  effort: number | null;
  areaPath: string | null;
  iterationPath: string | null;
  assignedTo: string | null;
  tags: string[];
  templateId: string | null;
  templateVersion: number | null;
  parentTempKey: string | null;
  qualityScore: number;
  validationIssues: unknown[];
  duplicateWarnings: unknown[];
  orderIndex: number;
}

export interface GenerationPlanResult {
  missingInputs: MissingInputPrompt[];
  items: GeneratedProposalItem[];
  relationships: Array<{
    parentTempKey: string;
    childTempKey: string;
  }>;
  averageQualityScore: number;
  templateVersionsSnapshot: Record<string, { templateId: string; version: number }>;
  ruleVersionsSnapshot: Array<{ ruleId?: string; code: string; version: number }>;
}

function getStrategyWorkItemTypes(
  strategy: GenerationStrategy,
  singleType?: string
): string[] {
  switch (strategy) {
    case "EPIC_FEATURE_STORY_TASK_QA":
      return ["Epic", "Feature", "User Story", "Task", "QA Task"];
    case "FEATURE_STORY_TASK":
      return ["Feature", "User Story", "Task"];
    case "STORY_TASK_QA":
      return ["User Story", "Task", "QA Task"];
    case "SINGLE_ITEM":
      return [singleType || "User Story"];
  }
}

export function buildDeterministicProposals(
  input: GenerateProposalsInput
): GenerationPlanResult {
  const missingInputs: MissingInputPrompt[] = [];
  const typesInStrategy = getStrategyWorkItemTypes(
    input.strategy,
    input.singleWorkItemType
  );

  // 1. Validate required structured user inputs BEFORE generating anything
  if (!input.requirement.title.trim()) {
    missingInputs.push({
      key: "requirement.title",
      field: "title",
      workItemType: "Requirement",
      message: "Requirement title is required.",
      required: true,
    });
  }
  if (!input.requirement.businessObjective.trim()) {
    missingInputs.push({
      key: "requirement.businessObjective",
      field: "businessObjective",
      workItemType: "Requirement",
      message: "Business objective is required.",
      required: true,
    });
  }
  if (!input.requirement.expectedBehaviour.trim()) {
    missingInputs.push({
      key: "requirement.expectedBehaviour",
      field: "expectedBehaviour",
      workItemType: "Requirement",
      message: "Expected behaviour is required.",
      required: true,
    });
  }

  // Auto-populate deterministic AC, Story Points, and Tasks from Requirement + Templates when enabled
  const resolvedAC =
    input.explicitAcceptanceCriteria && input.explicitAcceptanceCriteria.length > 0
      ? input.explicitAcceptanceCriteria
      : input.autoPopulateFromTemplates &&
        input.requirement.scope.trim() &&
        input.requirement.expectedBehaviour.trim()
      ? deriveAcceptanceCriteriaFromRequirement(input.requirement)
      : [];

  const resolvedStoryPoints =
    input.explicitEstimates?.storyPoints !== null &&
    input.explicitEstimates?.storyPoints !== undefined
      ? input.explicitEstimates.storyPoints
      : input.autoPopulateFromTemplates
      ? deriveDefaultStoryPoints(input.requirement.priority)
      : null;

  const resolvedTasks =
    input.explicitTasks && input.explicitTasks.some((t) => t.title.trim().length > 0)
      ? input.explicitTasks
      : input.autoPopulateFromTemplates
      ? deriveTemplateTasksFromRequirement(input.requirement)
      : [];

  // Check explicit acceptance criteria when story/PBI/bug/enhancement is included
  const needsStoryAC = typesInStrategy.some((t) =>
    ["User Story", "Product Backlog Item", "Bug", "Enhancement"].includes(t)
  );
  const hasExplicitAC =
    resolvedAC.length > 0 ||
    (input.explicitStories &&
      input.explicitStories.some(
        (s) => s.acceptanceCriteriaRows && s.acceptanceCriteriaRows.length > 0
      ));

  if (needsStoryAC && !hasExplicitAC) {
    missingInputs.push({
      key: "explicitAcceptanceCriteria",
      field: "acceptanceCriteria",
      workItemType: "User Story",
      message:
        "Provide explicit Acceptance Criteria rows (this deterministic generator never invents acceptance criteria).",
      required: true,
    });
  }

  // Check explicit estimation if the matching template requires estimation
  if (
    typesInStrategy.includes("User Story") &&
    input.templatesByType["User Story"]?.estimationRequired &&
    (resolvedStoryPoints === null || resolvedStoryPoints === undefined) &&
    (!input.explicitStories ||
      input.explicitStories.some((s) => s.storyPoints === null || s.storyPoints === undefined))
  ) {
    missingInputs.push({
      key: "explicitEstimates.storyPoints",
      field: "storyPoints",
      workItemType: "User Story",
      message:
        "Story Points are required by the active User Story template. Enter an explicit estimate.",
      required: true,
    });
  }

  // Check explicit task selections when strategy includes Task or QA Task
  const hasExplicitTasks = Boolean(
    resolvedTasks.some((t) => t.title.trim().length > 0)
  );
  if (
    (typesInStrategy.includes("Task") || typesInStrategy.includes("QA Task")) &&
    !hasExplicitTasks
  ) {
    missingInputs.push({
      key: "explicitTasks",
      field: "tasks",
      workItemType: "Task / QA Task",
      message:
        "Select or enter explicit Task / QA Task breakdown items (the system will not invent task breakdowns).",
      required: true,
    });
  }

  // Ensure templates exist for all requested types
  const templateVersionsSnapshot: Record<
    string,
    { templateId: string; version: number }
  > = {};

  for (const typeName of typesInStrategy) {
    const tpl = input.templatesByType[typeName];
    if (tpl) {
      templateVersionsSnapshot[typeName] = {
        templateId: tpl.id,
        version: tpl.version,
      };
    } else {
      missingInputs.push({
        key: `template.${typeName}`,
        field: "template",
        workItemType: typeName,
        message: `No active Ticket Template found for "${typeName}". Configure a template first.`,
        required: true,
      });
    }
  }

  const items: GeneratedProposalItem[] = [];
  const relationships: Array<{ parentTempKey: string; childTempKey: string }> = [];
  let seq = 1;
  const nextKey = () => `ITEM-${seq++}`;

  const renderWithTemplate = (
    workItemType: string,
    opts: {
      itemTitle?: string;
      itemNotes?: string;
      acceptanceCriteriaRows?: string[];
      priority?: number;
      storyPoints?: number | null;
      effort?: number | null;
      assignedTo?: string | null;
      parentTempKey: string | null;
      parentWorkItemType?: string | null;
    }
  ): GeneratedProposalItem => {
    const tpl = input.templatesByType[workItemType];
    const rendered = tpl
      ? renderTicketFromTemplate(tpl, {
          requirementCode: input.requirement.code,
          requirementTitle: input.requirement.title,
          requirementType: input.requirement.requirementType,
          description: input.requirement.description,
          businessObjective: input.requirement.businessObjective,
          expectedBehaviour: input.requirement.expectedBehaviour,
          scope: input.requirement.scope,
          outOfScope: input.requirement.outOfScope,
          priority: opts.priority ?? input.requirement.priority ?? tpl.defaultPriority,
          targetRelease: input.requirement.targetRelease,
          additionalNotes: input.requirement.additionalNotes,
          projectName: input.projectName,
          itemTitle: opts.itemTitle,
          itemNotes: opts.itemNotes,
          acceptanceCriteriaRows: opts.acceptanceCriteriaRows,
        })
      : {
          title: opts.itemTitle || input.requirement.title,
          description: input.requirement.description,
          acceptanceCriteria: (opts.acceptanceCriteriaRows ?? []).join("\n"),
          tags: [input.requirement.code],
        };

    const tempKey = nextKey();
    const evalReport = evaluateWorkItem(
      {
        proposedId: tempKey,
        tempKey,
        workItemType,
        title: rendered.title,
        description: rendered.description,
        acceptanceCriteria: rendered.acceptanceCriteria,
        priority: opts.priority ?? input.requirement.priority ?? tpl?.defaultPriority ?? 2,
        storyPoints: opts.storyPoints ?? null,
        effort: opts.effort ?? null,
        assignedTo: opts.assignedTo ?? null,
        areaPath: input.areaPath ?? null,
        iterationPath: input.iterationPath ?? null,
        tags: rendered.tags,
        hasParent: Boolean(opts.parentTempKey),
        parentWorkItemType: opts.parentWorkItemType ?? null,
      },
      input.rules,
      { candidatesForDuplicateCheck: input.duplicateCandidates },
      input.azureProjectId
    );

    if (opts.parentTempKey) {
      relationships.push({
        parentTempKey: opts.parentTempKey,
        childTempKey: tempKey,
      });
    }

    const item: GeneratedProposalItem = {
      tempKey,
      workItemType,
      title: rendered.title,
      description: rendered.description,
      acceptanceCriteria: rendered.acceptanceCriteria,
      priority: opts.priority ?? input.requirement.priority ?? tpl?.defaultPriority ?? 2,
      storyPoints: opts.storyPoints ?? null,
      effort: opts.effort ?? null,
      areaPath: input.areaPath ?? null,
      iterationPath: input.iterationPath ?? null,
      assignedTo: opts.assignedTo ?? null,
      tags: rendered.tags,
      templateId: tpl?.id ?? null,
      templateVersion: tpl?.version ?? null,
      parentTempKey: opts.parentTempKey,
      qualityScore: evalReport.qualityScore,
      validationIssues: evalReport.issues,
      duplicateWarnings: evalReport.duplicateMatches,
      orderIndex: items.length,
    };

    items.push(item);
    return item;
  };

  if (input.strategy === "SINGLE_ITEM") {
    const singleType = input.singleWorkItemType || "User Story";
    renderWithTemplate(singleType, {
      itemTitle: input.requirement.title,
      acceptanceCriteriaRows: resolvedAC,
      priority: input.requirement.priority,
      storyPoints: resolvedStoryPoints,
      effort: input.explicitEstimates?.featureEffort ?? null,
      parentTempKey: null,
    });
  } else {
    let currentParentKey: string | null = null;
    let currentParentType: string | null = null;

    if (typesInStrategy.includes("Epic")) {
      const epic = renderWithTemplate("Epic", {
        itemTitle: input.requirement.title,
        acceptanceCriteriaRows: resolvedAC,
        priority: input.requirement.priority,
        effort: input.explicitEstimates?.epicEffort ?? null,
        parentTempKey: null,
      });
      currentParentKey = epic.tempKey;
      currentParentType = "Epic";
    }

    if (typesInStrategy.includes("Feature")) {
      const feature = renderWithTemplate("Feature", {
        itemTitle: input.requirement.title,
        acceptanceCriteriaRows: resolvedAC,
        priority: input.requirement.priority,
        effort: input.explicitEstimates?.featureEffort ?? null,
        parentTempKey: currentParentKey,
        parentWorkItemType: currentParentType,
      });
      currentParentKey = feature.tempKey;
      currentParentType = "Feature";
    }

    const storyItems: GeneratedProposalItem[] = [];
    if (typesInStrategy.includes("User Story")) {
      const storiesInput =
        input.explicitStories && input.explicitStories.length > 0
          ? input.explicitStories
          : [
              {
                title: input.requirement.title,
                storyPoints: resolvedStoryPoints,
                priority: input.requirement.priority,
                acceptanceCriteriaRows: resolvedAC,
              },
            ];

      for (const s of storiesInput) {
        const story = renderWithTemplate("User Story", {
          itemTitle: s.title,
          itemNotes: s.notes,
          acceptanceCriteriaRows:
            s.acceptanceCriteriaRows ?? resolvedAC,
          priority: s.priority ?? input.requirement.priority,
          storyPoints: s.storyPoints ?? resolvedStoryPoints,
          parentTempKey: currentParentKey,
          parentWorkItemType: currentParentType,
        });
        storyItems.push(story);
      }
    }

    const defaultTaskParent =
      storyItems[0]?.tempKey ?? currentParentKey;
    const defaultTaskParentType =
      storyItems[0]?.workItemType ?? currentParentType;

    if (resolvedTasks.length > 0) {
      for (const task of resolvedTasks) {
        if (!task.title.trim()) continue;
        const parentKey = task.parentTempKey || defaultTaskParent;
        const parentObj = items.find((i) => i.tempKey === parentKey);
        renderWithTemplate(task.workItemType, {
          itemTitle: task.title,
          itemNotes: task.notes,
          acceptanceCriteriaRows: task.acceptanceCriteriaRows,
          priority: task.priority ?? input.requirement.priority,
          storyPoints: task.storyPoints ?? null,
          effort: task.effort ?? null,
          assignedTo: task.assignedTo ?? null,
          parentTempKey: parentKey,
          parentWorkItemType: parentObj?.workItemType ?? defaultTaskParentType,
        });
      }
    }
  }

  const averageQualityScore =
    items.length > 0
      ? Math.round(
          items.reduce((acc, item) => acc + item.qualityScore, 0) / items.length
        )
      : 0;

  const ruleVersionsSnapshot = input.rules
    .filter((r) => r.enabled)
    .map((r) => ({
      ruleId: r.id,
      code: r.code,
      version: r.version,
    }));

  return {
    missingInputs,
    items,
    relationships,
    averageQualityScore,
    templateVersionsSnapshot,
    ruleVersionsSnapshot,
  };
}
