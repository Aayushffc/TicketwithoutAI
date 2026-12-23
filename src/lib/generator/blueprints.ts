import type { UserTaskBreakdownSelection } from "./engine";

export interface RequirementBlueprintInput {
  code: string;
  title: string;
  requirementType: string;
  businessObjective: string;
  expectedBehaviour: string;
  scope: string;
  priority: number;
}

interface BlueprintItem {
  workItemType: "Task" | "QA Task";
  titlePattern: string;
  notesPattern: string;
  effort: number;
}

const BLUEPRINTS_BY_TYPE: Record<string, BlueprintItem[]> = {
  "Bug Fix": [
    {
      workItemType: "Task",
      titlePattern: "Root-cause analysis & fix: {{title}}",
      notesPattern: "Expected behaviour: {{expectedBehaviour}}",
      effort: 3,
    },
    {
      workItemType: "Task",
      titlePattern: "Add regression tests for {{code}}",
      notesPattern: "Scope: {{scope}}",
      effort: 2,
    },
    {
      workItemType: "QA Task",
      titlePattern: "Verify defect fix and regression scenarios for {{title}}",
      notesPattern: "Verify expected behaviour: {{expectedBehaviour}}",
      effort: 2,
    },
  ],
  "Security / Platform": [
    {
      workItemType: "Task",
      titlePattern: "Implement security controls for {{title}}",
      notesPattern: "Objective: {{businessObjective}} | Scope: {{scope}}",
      effort: 4,
    },
    {
      workItemType: "Task",
      titlePattern: "Add validation & audit logging for {{code}}",
      notesPattern: "Expected behaviour: {{expectedBehaviour}}",
      effort: 3,
    },
    {
      workItemType: "QA Task",
      titlePattern: "Verify security & negative test cases for {{title}}",
      notesPattern: "Validate rejection of invalid/unauthorized inputs for {{code}}",
      effort: 3,
    },
    {
      workItemType: "QA Task",
      titlePattern: "Audit trail & compliance check for {{code}}",
      notesPattern: "Confirm audit records match {{expectedBehaviour}}",
      effort: 2,
    },
  ],
  Compliance: [
    {
      workItemType: "Task",
      titlePattern: "Implement compliance rules & data controls for {{title}}",
      notesPattern: "Objective: {{businessObjective}} | Scope: {{scope}}",
      effort: 4,
    },
    {
      workItemType: "Task",
      titlePattern: "Add audit evidence & validation checks for {{code}}",
      notesPattern: "Expected behaviour: {{expectedBehaviour}}",
      effort: 2,
    },
    {
      workItemType: "QA Task",
      titlePattern: "Verify compliance audit scenarios for {{title}}",
      notesPattern: "Validate against {{scope}}",
      effort: 3,
    },
  ],
  "Non-Functional": [
    {
      workItemType: "Task",
      titlePattern: "Implement performance & reliability updates for {{title}}",
      notesPattern: "Scope: {{scope}}",
      effort: 4,
    },
    {
      workItemType: "Task",
      titlePattern: "Add benchmarks & error handling for {{code}}",
      notesPattern: "Expected behaviour: {{expectedBehaviour}}",
      effort: 2,
    },
    {
      workItemType: "QA Task",
      titlePattern: "Verify non-functional thresholds for {{title}}",
      notesPattern: "Validate under target load: {{expectedBehaviour}}",
      effort: 3,
    },
  ],
};

const DEFAULT_BLUEPRINT: BlueprintItem[] = [
  {
    workItemType: "Task",
    titlePattern: "Backend & API implementation for {{title}}",
    notesPattern: "Objective: {{businessObjective}} | Expected: {{expectedBehaviour}}",
    effort: 4,
  },
  {
    workItemType: "Task",
    titlePattern: "UI & input validation for {{title}}",
    notesPattern: "Scope: {{scope}}",
    effort: 3,
  },
  {
    workItemType: "Task",
    titlePattern: "Unit & integration tests for {{code}}",
    notesPattern: "Verify expected behaviour: {{expectedBehaviour}}",
    effort: 2,
  },
  {
    workItemType: "QA Task",
    titlePattern: "Functional testing for {{title}}",
    notesPattern: "Test scope: {{scope}}",
    effort: 2,
  },
  {
    workItemType: "QA Task",
    titlePattern: "Edge-case & regression verification for {{code}}",
    notesPattern: "Confirm expected behaviour: {{expectedBehaviour}}",
    effort: 2,
  },
];

function fillPattern(pattern: string, req: RequirementBlueprintInput): string {
  return pattern
    .replace(/\{\{code\}\}/g, req.code)
    .replace(/\{\{title\}\}/g, req.title)
    .replace(/\{\{scope\}\}/g, req.scope)
    .replace(/\{\{businessObjective\}\}/g, req.businessObjective)
    .replace(/\{\{expectedBehaviour\}\}/g, req.expectedBehaviour);
}

function parseScopeClauses(scope: string): string[] {
  const lines = scope
    .split(/\r?\n|;/)
    .map((s) => s.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((s) => s.length >= 6);
  return lines.length >= 2 ? lines.slice(0, 6) : [];
}

/**
 * Deterministically derives a full Task & QA Task breakdown from structured
 * requirement fields and predefined templates—zero AI involved.
 */
export function deriveTemplateTasksFromRequirement(
  req: RequirementBlueprintInput
): UserTaskBreakdownSelection[] {
  const scopeClauses = parseScopeClauses(req.scope);
  if (scopeClauses.length >= 2) {
    const tasks: UserTaskBreakdownSelection[] = scopeClauses.map((clause) => ({
      workItemType: "Task",
      title: `Implement: ${clause}`.slice(0, 120),
      notes: `From ${req.code} scope: ${clause}. Expected: ${req.expectedBehaviour}`,
      effort: 3,
      priority: req.priority,
    }));
    tasks.push({
      workItemType: "Task",
      title: `Add unit & integration tests for ${req.code}`,
      notes: `Verify expected behaviour: ${req.expectedBehaviour}`,
      effort: 2,
      priority: req.priority,
    });
    tasks.push({
      workItemType: "QA Task",
      title: `Verify acceptance criteria & regression for ${req.title}`.slice(0, 120),
      notes: `Scope verified: ${req.scope}`,
      effort: 2,
      priority: req.priority,
    });
    return tasks;
  }

  const blueprint = BLUEPRINTS_BY_TYPE[req.requirementType] ?? DEFAULT_BLUEPRINT;
  return blueprint.map((item) => ({
    workItemType: item.workItemType,
    title: fillPattern(item.titlePattern, req).slice(0, 130),
    notes: fillPattern(item.notesPattern, req),
    effort: item.effort,
    priority: req.priority,
  }));
}

/**
 * Deterministically constructs Given/When/Then acceptance criteria from
 * the requirement's scope and expected behaviour when none were supplied manually.
 */
export function deriveAcceptanceCriteriaFromRequirement(
  req: RequirementBlueprintInput
): string[] {
  return [
    `Given ${req.scope}, When ${req.title} is executed, Then ${req.expectedBehaviour}`,
    `Given invalid or incomplete input for ${req.title}, When submitted, Then deterministic validation errors are shown without corrupting data.`,
  ];
}

export function deriveDefaultStoryPoints(priority: number): number {
  switch (priority) {
    case 1:
      return 5;
    case 2:
      return 3;
    case 3:
      return 2;
    default:
      return 1;
  }
}
