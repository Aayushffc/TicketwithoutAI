import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import {
  buildDeterministicProposals,
  GenerationStrategy,
  GenerationTemplateInput,
} from "@/lib/generator/engine";
import { safeJsonParse } from "@/lib/utils";
import type { DuplicateCandidate, ValidationRuleConfig } from "@/lib/rules/types";
import { recordAuditLog } from "@/lib/audit/logger";
import type { Prisma } from "@prisma/client";

const generateBatchSchema = z.object({
  requirementId: z.string().min(1),
  strategy: z.enum([
    "EPIC_FEATURE_STORY_TASK_QA",
    "FEATURE_STORY_TASK",
    "STORY_TASK_QA",
    "SINGLE_ITEM",
  ]),
  singleWorkItemType: z.string().optional(),
  areaPath: z.string().nullable().optional(),
  iterationPath: z.string().nullable().optional(),
  explicitEstimates: z
    .object({
      epicEffort: z.number().nullable().optional(),
      featureEffort: z.number().nullable().optional(),
      storyPoints: z.number().nullable().optional(),
    })
    .optional(),
  explicitAcceptanceCriteria: z.array(z.string()).optional(),
  explicitTasks: z
    .array(
      z.object({
        workItemType: z.enum([
          "Task",
          "QA Task",
          "User Story",
          "Bug",
          "Technical Debt",
          "Enhancement",
        ]),
        title: z.string().min(1),
        notes: z.string().optional(),
        effort: z.number().nullable().optional(),
        priority: z.number().int().min(1).max(4).optional(),
        assignedTo: z.string().nullable().optional(),
      })
    )
    .optional(),
  autoPopulateFromTemplates: z.boolean().default(true),
  previewOnly: z.boolean().default(false),
});

export async function GET() {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const batches = await prisma.generationBatch.findMany({
    include: {
      requirement: { select: { id: true, code: true, title: true } },
      azureProject: {
        select: {
          id: true,
          name: true,
          connection: { select: { mode: true } },
        },
      },
      createdBy: { select: { name: true, email: true } },
      proposedItems: {
        orderBy: { orderIndex: "asc" },
        include: { azureMapping: true },
      },
      relationships: true,
      approvals: {
        include: { reviewer: { select: { name: true, email: true } } },
        orderBy: { createdAt: "desc" },
      },
      syncJobs: {
        orderBy: { startedAt: "desc" },
        take: 3,
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ batches });
}

export async function POST(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const body = await req.json();
    const parsed = generateBatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid generation request", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const requirement = await prisma.requirement.findUnique({
      where: { id: d.requirementId },
      include: {
        azureProject: {
          include: { configuration: true },
        },
      },
    });

    if (!requirement) {
      return NextResponse.json({ error: "Requirement not found." }, { status: 404 });
    }

  const [templates, dbRules, existingWorkItems] = await Promise.all([
    prisma.ticketTemplate.findMany({
      where: {
        isActive: true,
        OR: [{ azureProjectId: requirement.azureProjectId }, { azureProjectId: null }],
      },
      orderBy: { azureProjectId: "desc" }, // project-specific overrides global
    }),
    prisma.validationRule.findMany({
      where: {
        enabled: true,
        OR: [{ azureProjectId: requirement.azureProjectId }, { azureProjectId: null }],
      },
    }),
    prisma.azureWorkItemCache.findMany({
      where: { azureProjectId: requirement.azureProjectId },
      select: { externalId: true, workItemType: true, title: true, state: true },
      take: 250,
    }),
  ]);

  const templatesByType: Record<string, GenerationTemplateInput> = {};
  for (const t of templates) {
    if (!templatesByType[t.workItemType]) {
      templatesByType[t.workItemType] = {
        id: t.id,
        name: t.name,
        workItemType: t.workItemType,
        version: t.version,
        titleStructure: t.titleStructure,
        descriptionStructure: t.descriptionStructure,
        acceptanceCriteriaFormat: t.acceptanceCriteriaFormat,
        acceptanceCriteriaBoilerplate: t.acceptanceCriteriaBoilerplate,
        defaultPriority: t.defaultPriority,
        estimationRequired: t.estimationRequired,
        estimationField: t.estimationField,
        defaultTags: safeJsonParse<string[]>(t.defaultTagsJson, []),
      };
    }
  }

  const rules: ValidationRuleConfig[] = dbRules.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description,
    category: r.category,
    handlerKey: r.handlerKey,
    azureProjectId: r.azureProjectId,
    applicableWorkItemTypes: safeJsonParse<string[]>(r.applicableWorkItemTypesJson, ["*"]),
    enabled: r.enabled,
    severity: r.severity,
    weight: r.weight,
    parameters: safeJsonParse<Record<string, unknown>>(r.parametersJson, {}),
    version: r.version,
  }));

  const duplicateCandidates: DuplicateCandidate[] = existingWorkItems.map((w) => ({
    externalId: w.externalId,
    workItemType: w.workItemType,
    title: w.title,
    state: w.state,
  }));

  const structuredReq = safeJsonParse<{
    acceptanceCriteria?: string[];
    storyPoints?: number;
    tasks?: Array<{
      workItemType: "Task" | "QA Task";
      title: string;
      notes?: string;
      effort?: number;
    }>;
  }>(requirement.structuredDataJson, {});

  const plan = buildDeterministicProposals({
    requirement: {
      code: requirement.code,
      title: requirement.title,
      description: requirement.description,
      requirementType: requirement.requirementType,
      businessObjective: requirement.businessObjective,
      expectedBehaviour: requirement.expectedBehaviour,
      scope: requirement.scope,
      outOfScope: requirement.outOfScope,
      priority: requirement.priority,
      targetRelease: requirement.targetRelease,
      additionalNotes: requirement.additionalNotes,
    },
    projectName: requirement.azureProject.name,
    azureProjectId: requirement.azureProjectId,
    strategy: d.strategy as GenerationStrategy,
    singleWorkItemType: d.singleWorkItemType,
    areaPath:
      d.areaPath ?? requirement.azureProject.configuration?.defaultAreaPath ?? null,
    iterationPath:
      d.iterationPath ??
      requirement.azureProject.configuration?.defaultIterationPath ??
      null,
    explicitEstimates: {
      storyPoints:
        d.explicitEstimates?.storyPoints ?? structuredReq.storyPoints ?? null,
      epicEffort: d.explicitEstimates?.epicEffort ?? null,
      featureEffort: d.explicitEstimates?.featureEffort ?? null,
    },
    explicitAcceptanceCriteria:
      d.explicitAcceptanceCriteria && d.explicitAcceptanceCriteria.length > 0
        ? d.explicitAcceptanceCriteria
        : structuredReq.acceptanceCriteria ?? [],
    explicitTasks:
      d.explicitTasks && d.explicitTasks.length > 0
        ? d.explicitTasks
        : structuredReq.tasks ?? [],
    autoPopulateFromTemplates: d.autoPopulateFromTemplates,
    templatesByType,
    rules,
    duplicateCandidates,
  });

  if (d.previewOnly || plan.missingInputs.length > 0) {
    return NextResponse.json({
      previewOnly: true,
      missingInputs: plan.missingInputs,
      plan,
    });
  }

    const lastBatch = await prisma.generationBatch.findFirst({
      orderBy: { createdAt: "desc" },
      select: { batchCode: true },
    });
    const lastNum = lastBatch?.batchCode?.match(/\d+$/)
      ? Number(lastBatch.batchCode.match(/\d+$/)![0])
      : 0;
    const batchCode = `GEN-${String(lastNum + 1).padStart(4, "0")}`;

    // Pre-generate deterministic UUIDs so we insert in 4 bulk operations (avoids Prisma P2028 timeout)
    const batchId = crypto.randomUUID();
    const idByTempKey = new Map<string, string>();
    const proposedRows = plan.items.map((item) => {
      const id = crypto.randomUUID();
      idByTempKey.set(item.tempKey, id);
      return {
        id,
        batchId,
        tempKey: item.tempKey,
        workItemType: item.workItemType,
        title: item.title,
        description: item.description,
        acceptanceCriteria: item.acceptanceCriteria,
        priority: item.priority,
        storyPoints: item.storyPoints,
        effort: item.effort,
        areaPath: item.areaPath,
        iterationPath: item.iterationPath,
        assignedTo: item.assignedTo,
        tagsJson: item.tags as unknown as Prisma.InputJsonValue,
        templateId: item.templateId,
        templateVersion: item.templateVersion,
        qualityScore: item.qualityScore,
        validationIssuesJson: item.validationIssues as unknown as Prisma.InputJsonValue,
        duplicateWarningsJson: item.duplicateWarnings as unknown as Prisma.InputJsonValue,
        approvalStatus: "PENDING" as const,
        orderIndex: item.orderIndex,
      };
    });

    const relationshipRows = plan.relationships
      .map((rel) => {
        const parentItemId = idByTempKey.get(rel.parentTempKey);
        const childItemId = idByTempKey.get(rel.childTempKey);
        if (!parentItemId || !childItemId) return null;
        return {
          id: crypto.randomUUID(),
          batchId,
          parentItemId,
          childItemId,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    await prisma.$transaction([
      prisma.generationBatch.create({
        data: {
          id: batchId,
          batchCode,
          requirementId: requirement.id,
          azureProjectId: requirement.azureProjectId,
          strategy: d.strategy,
          status: "READY_FOR_REVIEW",
          templateVersionsSnapshotJson:
            plan.templateVersionsSnapshot as unknown as Prisma.InputJsonValue,
          ruleVersionsSnapshotJson:
            plan.ruleVersionsSnapshot as unknown as Prisma.InputJsonValue,
          averageQualityScore: plan.averageQualityScore,
          createdById: authResult.actor.id,
        },
      }),
      prisma.proposedWorkItem.createMany({ data: proposedRows }),
      ...(relationshipRows.length > 0
        ? [prisma.proposedWorkItemRelationship.createMany({ data: relationshipRows })]
        : []),
      prisma.requirement.update({
        where: { id: requirement.id },
        data: { status: "GENERATED" },
      }),
    ]);

    const savedBatch = await prisma.generationBatch.findUnique({
      where: { id: batchId },
      include: {
        proposedItems: { orderBy: { orderIndex: "asc" } },
        relationships: true,
      },
    });

    await recordAuditLog({
      actorId: authResult.actor.id,
      actorEmail: authResult.actor.email,
      action: "GENERATION_BATCH_CREATED",
      entityType: "GenerationBatch",
      entityId: batchId,
      summary: `Generated ${plan.items.length} proposed work items (${batchCode}) from ${requirement.code} using ${d.strategy}`,
    });

    return NextResponse.json({ batch: savedBatch, missingInputs: [] }, { status: 201 });
  } catch (err) {
    console.error("[GeneratorBatches POST] Error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to generate work items.",
      },
      { status: 500 }
    );
  }
}
