import { findPotentialDuplicates } from "./duplicates";
import { EvaluatableWorkItem, EvaluationContext, RuleHandlerFn } from "./types";

const GENERIC_AC_PHRASES = [
  "work properly",
  "works properly",
  "good experience",
  "works as expected",
  "should work fine",
  "user friendly",
  "etc.",
];

const DEFAULT_PLACEHOLDERS = [
  "tbd",
  "todo",
  "n/a",
  "lorem ipsum",
  "placeholder",
  "to be determined",
  "coming soon",
  "???",
  "<insert",
  "[insert",
];

function stripHtml(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
}

function getFieldValue(item: EvaluatableWorkItem, fieldName: string): unknown {
  switch (fieldName) {
    case "title":
    case "System.Title":
      return item.title;
    case "description":
    case "System.Description":
      return item.description;
    case "acceptanceCriteria":
    case "Microsoft.VSTS.Common.AcceptanceCriteria":
      return item.acceptanceCriteria;
    case "priority":
    case "Microsoft.VSTS.Common.Priority":
      return item.priority;
    case "storyPoints":
    case "Microsoft.VSTS.Scheduling.StoryPoints":
      return item.storyPoints;
    case "effort":
    case "Microsoft.VSTS.Scheduling.Effort":
      return item.effort;
    case "assignedTo":
    case "System.AssignedTo":
      return item.assignedTo;
    case "areaPath":
    case "System.AreaPath":
      return item.areaPath;
    case "iterationPath":
    case "System.IterationPath":
      return item.iterationPath;
    case "tags":
    case "System.Tags":
      return item.tags;
    default:
      return item.customFields?.[fieldName];
  }
}

function isEmptyValue(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val === "string") return stripHtml(val).length === 0;
  if (Array.isArray(val)) return val.length === 0;
  return false;
}

function detectPlaceholders(text: string, customList?: string[]): string[] {
  const lower = stripHtml(text).toLowerCase();
  const list = customList && customList.length > 0 ? customList : DEFAULT_PLACEHOLDERS;
  return list.filter((token) => {
    const t = token.toLowerCase();
    // Match whole word for short tokens like "tbd", "todo", "n/a"
    if (/^[a-z0-9/]+$/.test(t) && t.length <= 5) {
      const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(lower);
    }
    return lower.includes(t);
  });
}

export const RULE_HANDLERS: Record<string, RuleHandlerFn> = {
  REQUIRED_FIELDS: (item, params) => {
    const fields = Array.isArray(params.fields)
      ? (params.fields as string[])
      : ["title", "description", "areaPath", "iterationPath"];
    const missing = fields.filter((f) => isEmptyValue(getFieldValue(item, f)));
    if (missing.length > 0) {
      return {
        passed: false,
        field: missing[0],
        message: `Missing required field(s): ${missing.join(", ")}.`,
        remediationHint: `Populate ${missing.join(", ")} before review or Azure sync.`,
      };
    }
    return { passed: true };
  },

  TITLE_FORMAT: (item, params) => {
    const title = (item.title ?? "").trim();
    const minLength = typeof params.minLength === "number" ? params.minLength : 10;
    const maxLength = typeof params.maxLength === "number" ? params.maxLength : 140;
    const requiredPrefix =
      typeof params.requiredPrefix === "string" ? params.requiredPrefix : "";
    const regexStr = typeof params.pattern === "string" ? params.pattern : "";

    if (title.length < minLength) {
      return {
        passed: false,
        field: "title",
        message: `Title is too short (${title.length} chars; minimum ${minLength}).`,
        remediationHint: "Provide a clear, descriptive engineering action or outcome in the title.",
      };
    }
    if (title.length > maxLength) {
      return {
        passed: false,
        field: "title",
        message: `Title exceeds maximum length (${title.length}/${maxLength} chars).`,
        remediationHint: "Move detailed context into the Description field.",
      };
    }

    const foundPlaceholders = detectPlaceholders(title);
    if (foundPlaceholders.length > 0) {
      return {
        passed: false,
        field: "title",
        message: `Title contains placeholder text (${foundPlaceholders.join(", ")}).`,
        remediationHint: "Replace placeholder tokens with concrete scope terminology.",
      };
    }

    if (requiredPrefix && !title.startsWith(requiredPrefix)) {
      return {
        passed: false,
        field: "title",
        message: `Title must begin with prefix "${requiredPrefix}".`,
        remediationHint: `Prepend "${requiredPrefix}" to the title.`,
      };
    }

    if (regexStr) {
      try {
        const regex = new RegExp(regexStr);
        if (!regex.test(title)) {
          return {
            passed: false,
            field: "title",
            message: `Title does not match configured pattern (${regexStr}).`,
            remediationHint: "Adjust the title to satisfy the project naming convention.",
          };
        }
      } catch {
        // Ignore invalid user-supplied regex safely
      }
    }

    return { passed: true };
  },

  DESCRIPTION_FORMAT: (item, params) => {
    const raw = item.description ?? "";
    const clean = stripHtml(raw);
    const minLength = typeof params.minLength === "number" ? params.minLength : 40;
    const requiredSections = Array.isArray(params.requiredSections)
      ? (params.requiredSections as string[])
      : [];

    if (clean.length < minLength) {
      return {
        passed: false,
        field: "description",
        message: `Description is missing or too brief (${clean.length} chars; minimum ${minLength}).`,
        remediationHint: "Document context, business objective, and expected system behavior.",
      };
    }

    const placeholders = detectPlaceholders(
      clean,
      Array.isArray(params.forbiddenPlaceholders)
        ? (params.forbiddenPlaceholders as string[])
        : undefined
    );
    if (placeholders.length > 0) {
      return {
        passed: false,
        field: "description",
        message: `Description contains unresolved placeholder(s): ${placeholders.join(", ")}.`,
        remediationHint: "Replace placeholder tokens with concrete specifications.",
      };
    }

    if (requiredSections.length > 0) {
      const lowerRaw = raw.toLowerCase();
      const missingSections = requiredSections.filter(
        (sec) => !lowerRaw.includes(sec.toLowerCase())
      );
      if (missingSections.length > 0) {
        return {
          passed: false,
          field: "description",
          message: `Description is missing required section(s): ${missingSections.join(", ")}.`,
          remediationHint: `Include sections for ${missingSections.join(", ")}.`,
        };
      }
    }

    return { passed: true };
  },

  ACCEPTANCE_CRITERIA_FORMAT: (item, params) => {
    const raw = item.acceptanceCriteria ?? "";
    const clean = stripHtml(raw);
    const format =
      typeof params.format === "string" ? params.format : "GIVEN_WHEN_THEN";
    const minLength = typeof params.minLength === "number" ? params.minLength : 25;

    if (clean.length < minLength) {
      return {
        passed: false,
        field: "acceptanceCriteria",
        message: "Acceptance criteria are missing or incomplete.",
        remediationHint: `Specify deterministic acceptance criteria using ${format} formatting.`,
      };
    }

    const placeholders = detectPlaceholders(clean);
    if (placeholders.length > 0) {
      return {
        passed: false,
        field: "acceptanceCriteria",
        message: `Acceptance criteria contain placeholder(s): ${placeholders.join(", ")}.`,
        remediationHint: "Replace placeholder text with verifiable test conditions.",
      };
    }

    const lowerClean = clean.toLowerCase();
    const genericMatched = GENERIC_AC_PHRASES.filter((phrase) =>
      lowerClean.includes(phrase)
    );
    if (genericMatched.length > 0) {
      return {
        passed: false,
        field: "acceptanceCriteria",
        message: `Acceptance criteria contain non-verifiable generic statement(s): "${genericMatched.join(
          '", "'
        )}".`,
        remediationHint:
          "Replace generic statements with observable inputs, actions, and system outcomes.",
      };
    }

    if (format === "GIVEN_WHEN_THEN") {
      const hasGiven = /\bgiven\b/i.test(clean);
      const hasWhen = /\bwhen\b/i.test(clean);
      const hasThen = /\bthen\b/i.test(clean);
      if (!hasGiven || !hasWhen || !hasThen) {
        const missingParts = [
          !hasGiven ? "Given" : null,
          !hasWhen ? "When" : null,
          !hasThen ? "Then" : null,
        ].filter(Boolean);
        return {
          passed: false,
          field: "acceptanceCriteria",
          message: `Acceptance criteria must follow Given/When/Then format (missing: ${missingParts.join(
            ", "
          )}).`,
          remediationHint: "Structure each scenario with Given <context>, When <action>, Then <outcome>.",
        };
      }
    } else if (format === "NUMBERED") {
      if (!/(?:^|\n)\s*1\.\s+/m.test(raw)) {
        return {
          passed: false,
          field: "acceptanceCriteria",
          message: "Acceptance criteria must use numbered items (1., 2., ...).",
          remediationHint: "Number each acceptance criterion sequentially starting at 1.",
        };
      }
    } else if (format === "CHECKLIST") {
      if (!/(?:^|\n)\s*[-*]\s*\[[ xX]\]/m.test(raw)) {
        return {
          passed: false,
          field: "acceptanceCriteria",
          message: "Acceptance criteria must use checklist items (- [ ]).",
          remediationHint: "Format criteria as markdown checkboxes (- [ ] Criterion).",
        };
      }
    }

    return { passed: true };
  },

  ESTIMATION_BOUNDS: (item, params) => {
    const field =
      params.field === "effort" ? "effort" : "storyPoints";
    const val = field === "effort" ? item.effort : item.storyPoints;
    const required = params.required !== false;
    const min = typeof params.min === "number" ? params.min : 0.5;
    const max = typeof params.max === "number" ? params.max : 21;
    const allowedValues = Array.isArray(params.allowedValues)
      ? (params.allowedValues as number[])
      : null;

    if (val === null || val === undefined) {
      if (!required) return { passed: true };
      return {
        passed: false,
        field,
        message: `Missing estimation value (${field}).`,
        remediationHint: `Provide a numeric estimate between ${min} and ${max}.`,
      };
    }

    if (val < min || val > max) {
      return {
        passed: false,
        field,
        message: `${field} (${val}) is outside allowed bounds [${min}, ${max}].`,
        remediationHint: `Adjust ${field} to fall within [${min}, ${max}] or split the ticket.`,
      };
    }

    if (allowedValues && allowedValues.length > 0 && !allowedValues.includes(val)) {
      return {
        passed: false,
        field,
        message: `${field} (${val}) must be one of the configured values: ${allowedValues.join(
          ", "
        )}.`,
        remediationHint: `Select an allowed estimation value (${allowedValues.join(", ")}).`,
      };
    }

    return { passed: true };
  },

  PRIORITY_RANGE: (item, params) => {
    const min = typeof params.min === "number" ? params.min : 1;
    const max = typeof params.max === "number" ? params.max : 4;
    if (item.priority === null || item.priority === undefined) {
      return {
        passed: false,
        field: "priority",
        message: "Priority is not set.",
        remediationHint: `Assign a priority between ${min} and ${max}.`,
      };
    }
    if (item.priority < min || item.priority > max) {
      return {
        passed: false,
        field: "priority",
        message: `Priority ${item.priority} is outside allowed range [${min}, ${max}].`,
        remediationHint: `Set priority to an integer in [${min}, ${max}].`,
      };
    }
    return { passed: true };
  },

  WORK_ITEM_HIERARCHY: (item, params) => {
    const requireParent = params.requireParent !== false;
    const allowedParentTypes = Array.isArray(params.allowedParentTypes)
      ? (params.allowedParentTypes as string[])
      : [];

    const hasParent = Boolean(item.hasParent || item.parentId);
    if (requireParent && !hasParent) {
      return {
        passed: false,
        field: "parentId",
        message: `${item.workItemType} must be linked to a parent work item.`,
        remediationHint:
          allowedParentTypes.length > 0
            ? `Link this item under a parent (${allowedParentTypes.join(" or ")}).`
            : "Establish a parent hierarchy link before synchronization.",
      };
    }

    if (
      hasParent &&
      item.parentWorkItemType &&
      allowedParentTypes.length > 0 &&
      !allowedParentTypes.includes(item.parentWorkItemType)
    ) {
      return {
        passed: false,
        field: "parentId",
        message: `Invalid parent type "${item.parentWorkItemType}" for ${item.workItemType}. Expected: ${allowedParentTypes.join(
          ", "
        )}.`,
        remediationHint: `Re-parent under ${allowedParentTypes.join(" or ")}.`,
      };
    }

    return { passed: true };
  },

  REQUIRED_TAGS: (item, params) => {
    const tags = item.tags ?? [];
    const minCount = typeof params.minCount === "number" ? params.minCount : 1;
    const requiredTags = Array.isArray(params.requiredTags)
      ? (params.requiredTags as string[])
      : [];

    if (tags.length < minCount) {
      return {
        passed: false,
        field: "tags",
        message: `At least ${minCount} tag(s) required (found ${tags.length}).`,
        remediationHint: "Add domain, release, or component tags.",
      };
    }

    if (requiredTags.length > 0) {
      const lowerTags = new Set(tags.map((t) => t.toLowerCase()));
      const missing = requiredTags.filter((t) => !lowerTags.has(t.toLowerCase()));
      if (missing.length > 0) {
        return {
          passed: false,
          field: "tags",
          message: `Missing mandatory tag(s): ${missing.join(", ")}.`,
          remediationHint: `Include required tag(s): ${missing.join(", ")}.`,
        };
      }
    }

    return { passed: true };
  },

  DUPLICATE_DETECTION: (item: EvaluatableWorkItem, params, context: EvaluationContext) => {
    const threshold =
      typeof params.threshold === "number" ? params.threshold : 0.65;
    const duplicates = findPotentialDuplicates(
      item.title,
      context.candidatesForDuplicateCheck,
      {
        threshold,
        excludeExternalId: item.externalId,
        excludeProposedId: item.proposedId,
        sourceTags: item.tags,
      }
    );

    if (duplicates.length > 0) {
      const top = duplicates[0];
      return {
        passed: false,
        field: "title",
        message: `Potential duplicate detected (${Math.round(
          top.similarity * 100
        )}% similarity with "${top.title}").`,
        remediationHint:
          "Review existing tickets before creating a new work item. No existing ticket was modified.",
        duplicates,
      };
    }

    return { passed: true, duplicates: [] };
  },
};

export function getRegisteredHandlerKeys(): string[] {
  return Object.keys(RULE_HANDLERS);
}
