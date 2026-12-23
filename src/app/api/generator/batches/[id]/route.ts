import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { evaluateWorkItem } from "@/lib/rules/evaluator";
import { safeJsonParse } from "@/lib/utils";
import type { DuplicateCandidate, ValidationRuleConfig } from "@/lib/rules/types";
import { recordAuditLog } from "@/lib/audit/logger";
import type { Prisma } from "@prisma/client";

const updateProposalSchema = z.object({
  action: z.enum([
    "UPDATE_ITEM",
    "ADD_ITEM",
    "REMOVE_ITEM",
    "REORDER_ITEM",
    "REVALIDATE_BATCH",
  ]),
  itemId: z.string().optional(),
  direction: z.enum(["UP", "DOWN"]).optional(),
  data: z
    .object({
      workItemType: z.string().optional(),
      title: z.string().min(2).optional(),
      description: z.string().optional(),
      acceptanceCriteria: z.string().nullable().optional(),
      priority: z.number().int().min(1).max(4).optional(),
      storyPoints: z.number().nullable().optional(),
      effort: z.number().nullable().optional(),
      areaPath: z.string().nullable().optional(),
      iterationPath: z.string().nullable().optional(),
      assignedTo: z.string().nullable().optional(),
      tags: z.array(z.string()).optional(),
      parentItemId: z.string().nullable().optional(),
    })
    .optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const { id: batchId } = await context.params;
  const batch = await prisma.generationBatch.findUnique({
    where: { id: batchId },
    include: { proposedItems: true, relationships: true },
  });

  if (!batch) {
    return NextResponse.json({ error: "Batch not found." }, { status: 404 });
  }

  const body = await req.json();
  const parsed = updateProposalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid proposal update", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const dbRules = await prisma.validationRule.findMany({
    where: {
      enabled: true,
      OR: [{ azureProjectId: batch.azureProjectId }, { azureProjectId: null }],
    },
  });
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

  const cached = await prisma.azureWorkItemCache.findMany({
    where: { azureProjectId: batch.azureProjectId },
    select: {
      externalId: true,
      workItemType: true,
      title: true,
      state: true,
      tagsJson: true,
    },
    take: 250,
  });
  const candidates: DuplicateCandidate[] = cached.map((c) => ({
    externalId: c.externalId,
    workItemType: c.workItemType,
    title: c.title,
    state: c.state,
    tags: safeJsonParse<string[]>(c.tagsJson, []),
  }));

  const { action, itemId, direction, data } = parsed.data;

  if (action === "REMOVE_ITEM" && itemId) {
    await prisma.proposedWorkItem.delete({ where: { id: itemId } });
    await recordAuditLog({
      actorId: authResult.actor.id,
      actorEmail: authResult.actor.email,
      action: "PROPOSED_ITEM_REMOVED",
      entityType: "GenerationBatch",
      entityId: batchId,
      summary: `Removed proposed item ${itemId} from batch ${batch.batchCode}`,
    });
  } else if (action === "ADD_ITEM" && data?.title && data?.workItemType) {
    const tempKey = `ITEM-${batch.proposedItems.length + 1}-${Date.now() % 1000}`;
    const report = evaluateWorkItem(
      {
        proposedId: tempKey,
        workItemType: data.workItemType,
        title: data.title,
        description: data.description ?? "",
        acceptanceCriteria: data.acceptanceCriteria ?? "",
        priority: data.priority ?? 2,
        storyPoints: data.storyPoints ?? null,
        effort: data.effort ?? null,
        areaPath: data.areaPath ?? null,
        iterationPath: data.iterationPath ?? null,
        assignedTo: data.assignedTo ?? null,
        tags: data.tags ?? [],
        hasParent: Boolean(data.parentItemId),
      },
      rules,
      { candidatesForDuplicateCheck: candidates },
      batch.azureProjectId
    );

    const created = await prisma.proposedWorkItem.create({
      data: {
        batchId,
        tempKey,
        workItemType: data.workItemType,
        title: data.title,
        description: data.description ?? "",
        acceptanceCriteria: data.acceptanceCriteria ?? "",
        priority: data.priority ?? 2,
        storyPoints: data.storyPoints ?? null,
        effort: data.effort ?? null,
        areaPath: data.areaPath ?? null,
        iterationPath: data.iterationPath ?? null,
        assignedTo: data.assignedTo ?? null,
        tagsJson: data.tags ?? [],
        qualityScore: report.qualityScore,
        validationIssuesJson: report.issues as unknown as Prisma.InputJsonValue,
        duplicateWarningsJson:
          report.duplicateMatches as unknown as Prisma.InputJsonValue,
        orderIndex: batch.proposedItems.length,
      },
    });

    if (data.parentItemId) {
      await prisma.proposedWorkItemRelationship.create({
        data: {
          batchId,
          parentItemId: data.parentItemId,
          childItemId: created.id,
        },
      });
    }
  } else if (action === "UPDATE_ITEM" && itemId && data) {
    const existingItem = batch.proposedItems.find((i) => i.id === itemId);
    if (!existingItem) {
      return NextResponse.json({ error: "Proposed item not found." }, { status: 404 });
    }

    const hasParent = batch.relationships.some((r) => r.childItemId === itemId);
    const nextTitle = data.title ?? existingItem.title;
    const nextDesc = data.description ?? existingItem.description;
    const nextAc =
      data.acceptanceCriteria !== undefined
        ? data.acceptanceCriteria
        : existingItem.acceptanceCriteria;
    const nextPriority = data.priority ?? existingItem.priority;
    const nextSp =
      data.storyPoints !== undefined ? data.storyPoints : existingItem.storyPoints;
    const nextEffort =
      data.effort !== undefined ? data.effort : existingItem.effort;
    const nextArea =
      data.areaPath !== undefined ? data.areaPath : existingItem.areaPath;
    const nextIter =
      data.iterationPath !== undefined
        ? data.iterationPath
        : existingItem.iterationPath;
    const nextAssigned =
      data.assignedTo !== undefined ? data.assignedTo : existingItem.assignedTo;
    const nextTags =
      data.tags ?? safeJsonParse<string[]>(existingItem.tagsJson, []);

    const report = evaluateWorkItem(
      {
        proposedId: existingItem.id,
        workItemType: existingItem.workItemType,
        title: nextTitle,
        description: nextDesc,
        acceptanceCriteria: nextAc,
        priority: nextPriority,
        storyPoints: nextSp,
        effort: nextEffort,
        areaPath: nextArea,
        iterationPath: nextIter,
        assignedTo: nextAssigned,
        tags: nextTags,
        hasParent,
      },
      rules,
      { candidatesForDuplicateCheck: candidates },
      batch.azureProjectId
    );

    await prisma.proposedWorkItem.update({
      where: { id: itemId },
      data: {
        title: nextTitle,
        description: nextDesc,
        acceptanceCriteria: nextAc,
        priority: nextPriority,
        storyPoints: nextSp,
        effort: nextEffort,
        areaPath: nextArea,
        iterationPath: nextIter,
        assignedTo: nextAssigned,
        tagsJson: nextTags,
        qualityScore: report.qualityScore,
        validationIssuesJson: report.issues as unknown as Prisma.InputJsonValue,
        duplicateWarningsJson:
          report.duplicateMatches as unknown as Prisma.InputJsonValue,
      },
    });
  } else if (action === "REORDER_ITEM" && itemId && direction) {
    const ordered = [...batch.proposedItems].sort(
      (a, b) => a.orderIndex - b.orderIndex
    );
    const idx = ordered.findIndex((i) => i.id === itemId);
    const targetIdx = direction === "UP" ? idx - 1 : idx + 1;
    if (idx >= 0 && targetIdx >= 0 && targetIdx < ordered.length) {
      const current = ordered[idx];
      const swap = ordered[targetIdx];
      await prisma.$transaction([
        prisma.proposedWorkItem.update({
          where: { id: current.id },
          data: { orderIndex: swap.orderIndex },
        }),
        prisma.proposedWorkItem.update({
          where: { id: swap.id },
          data: { orderIndex: current.orderIndex },
        }),
      ]);
    }
  } else if (action === "REVALIDATE_BATCH") {
    for (const item of batch.proposedItems) {
      const hasParent = batch.relationships.some((r) => r.childItemId === item.id);
      const report = evaluateWorkItem(
        {
          proposedId: item.id,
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
          tags: safeJsonParse<string[]>(item.tagsJson, []),
          hasParent,
        },
        rules,
        { candidatesForDuplicateCheck: candidates },
        batch.azureProjectId
      );
      await prisma.proposedWorkItem.update({
        where: { id: item.id },
        data: {
          qualityScore: report.qualityScore,
          validationIssuesJson: report.issues as unknown as Prisma.InputJsonValue,
          duplicateWarningsJson:
            report.duplicateMatches as unknown as Prisma.InputJsonValue,
        },
      });
    }
  }

  const refreshed = await prisma.generationBatch.findUnique({
    where: { id: batchId },
    include: {
      proposedItems: { orderBy: { orderIndex: "asc" } },
      relationships: true,
    },
  });

  if (refreshed && refreshed.proposedItems.length > 0) {
    const avg = Math.round(
      refreshed.proposedItems.reduce((a, b) => a + b.qualityScore, 0) /
        refreshed.proposedItems.length
    );
    await prisma.generationBatch.update({
      where: { id: batchId },
      data: { averageQualityScore: avg },
    });
  }

  return NextResponse.json({ batch: refreshed });
}
