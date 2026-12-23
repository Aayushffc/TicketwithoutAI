export interface TemplateRenderContext {
  requirementCode: string;
  requirementTitle: string;
  requirementType: string;
  description: string;
  businessObjective: string;
  expectedBehaviour: string;
  scope: string;
  outOfScope?: string | null;
  priority: number;
  targetRelease?: string | null;
  additionalNotes?: string | null;
  projectName: string;
  itemTitle?: string;
  itemNotes?: string;
  acceptanceCriteriaRows?: string[];
}

export interface RenderedTemplateOutput {
  title: string;
  description: string;
  acceptanceCriteria: string;
  tags: string[];
}

const PLACEHOLDER_REGEX = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function substituteTemplatePlaceholders(
  template: string,
  values: Record<string, string>
): string {
  return template.replace(PLACEHOLDER_REGEX, (_match, key: string) => {
    const val = values[key];
    return val !== undefined && val !== "" ? val : "";
  });
}

export function formatAcceptanceCriteriaByTemplate(
  format: string,
  rows: string[],
  boilerplate: string | null | undefined,
  contextValues: Record<string, string>
): string {
  const cleanRows = rows.map((r) => r.trim()).filter(Boolean);
  if (cleanRows.length > 0) {
    if (format === "GIVEN_WHEN_THEN") {
      return cleanRows
        .map((row, idx) => {
          // If row already uses Given/When/Then keywords, preserve verbatim
          if (/\bgiven\b/i.test(row) && /\bwhen\b/i.test(row) && /\bthen\b/i.test(row)) {
            return `${idx + 1}. ${row}`;
          }
          return `${idx + 1}. Given ${contextValues.scope || "the configured system state"}, When ${row}, Then ${contextValues.expectedBehaviour || "the expected outcome is verified"}.`;
        })
        .join("\n");
    }
    if (format === "CHECKLIST") {
      return cleanRows.map((row) => `- [ ] ${row}`).join("\n");
    }
    if (format === "NUMBERED") {
      return cleanRows.map((row, idx) => `${idx + 1}. ${row}`).join("\n");
    }
    return cleanRows.join("\n");
  }

  if (boilerplate && boilerplate.trim()) {
    return substituteTemplatePlaceholders(boilerplate, contextValues);
  }

  return "";
}

export function renderTicketFromTemplate(
  template: {
    titleStructure: string;
    descriptionStructure: string;
    acceptanceCriteriaFormat: string;
    acceptanceCriteriaBoilerplate?: string | null;
    defaultTags?: string[];
  },
  ctx: TemplateRenderContext
): RenderedTemplateOutput {
  const values: Record<string, string> = {
    requirementCode: ctx.requirementCode,
    requirementTitle: ctx.requirementTitle,
    requirementType: ctx.requirementType,
    title: ctx.itemTitle || ctx.requirementTitle,
    description: ctx.description,
    businessObjective: ctx.businessObjective,
    expectedBehaviour: ctx.expectedBehaviour,
    scope: ctx.scope,
    outOfScope: ctx.outOfScope || "None specified.",
    priority: String(ctx.priority),
    targetRelease: ctx.targetRelease || "Unscheduled",
    additionalNotes: ctx.additionalNotes || "None.",
    projectName: ctx.projectName,
    itemNotes: ctx.itemNotes || "",
  };

  const title = substituteTemplatePlaceholders(template.titleStructure, values)
    .replace(/\s+/g, " ")
    .trim();

  const description = substituteTemplatePlaceholders(
    template.descriptionStructure,
    values
  ).trim();

  const acceptanceCriteria = formatAcceptanceCriteriaByTemplate(
    template.acceptanceCriteriaFormat,
    ctx.acceptanceCriteriaRows ?? [],
    template.acceptanceCriteriaBoilerplate,
    values
  );

  const tags = Array.from(
    new Set([
      ...(template.defaultTags ?? []),
      ctx.requirementCode,
      ...(ctx.targetRelease ? [`release:${ctx.targetRelease}`] : []),
    ])
  );

  return {
    title,
    description,
    acceptanceCriteria,
    tags,
  };
}
