import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { decryptSecret } from "@/lib/security/encryption";
import { AzureDevOpsClient } from "@/lib/azure/client";
import { evaluateWorkItem } from "@/lib/rules/evaluator";
import type { EvaluatableWorkItem, ValidationRuleConfig } from "@/lib/rules/types";
import { safeJsonParse } from "@/lib/utils";
import { recordAuditLog } from "@/lib/audit/logger";
import type { Prisma } from "@prisma/client";

const runValidationSchema = z.object({
  azureProjectId: z.string().min(1),
  workItemTypes: z.array(z.string()).optional(),
  limit: z.number().int().min(1).max(200).default(50),
});

export async function POST(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const body = await req.json();
  const parsed = runValidationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid validation request", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { azureProjectId, workItemTypes, limit } = parsed.data;
  const project = await prisma.azureProject.findUnique({
    where: { id: azureProjectId },
    include: { connection: true },
  });

  if (!project) {
    return NextResponse.json({ error: "Azure project not found." }, { status: 404 });
  }

  const dbRules = await prisma.validationRule.findMany({
    where: {
      enabled: true,
      OR: [{ azureProjectId: null }, { azureProjectId }],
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

  let workItems: EvaluatableWorkItem[] = [];
  const sourceMode = project.connection.mode;

  if (sourceMode === "LIVE_AZURE" && project.connection.encryptedSecret) {
    const pat = decryptSecret(project.connection.encryptedSecret);
    const client = new AzureDevOpsClient({
      organizationUrl: project.connection.organizationUrl,
      organizationName: project.connection.organizationName,
      pat,
      apiVersion: project.connection.apiVersion,
    });
    const res = await client.getProjectWorkItemsPaginated(project.name, {
      workItemTypes,
      page: 1,
      pageSize: limit,
    });
    workItems = res.items.map((w) => ({
      externalId: w.id,
      workItemType: w.workItemType,
      title: w.title,
      description: w.description,
      acceptanceCriteria: w.acceptanceCriteria,
      priority: w.priority,
      storyPoints: w.storyPoints,
      effort: w.effort,
      assignedTo: w.assignedTo,
      areaPath: w.areaPath,
      iterationPath: w.iterationPath,
      tags: w.tags,
      parentId: w.parentId,
      hasParent: Boolean(w.parentId),
      customFields: w.rawFields,
    }));
  } else {
    const sandboxItems = await prisma.azureWorkItemCache.findMany({
      where: {
        azureProjectId,
        sourceMode: "DEMO_SANDBOX",
        ...(workItemTypes && workItemTypes.length > 0
          ? { workItemType: { in: workItemTypes } }
          : {}),
      },
      take: limit,
      orderBy: { externalId: "asc" },
    });
    workItems = sandboxItems.map((w) => ({
      externalId: w.externalId,
      workItemType: w.workItemType,
      title: w.title,
      description: w.description,
      acceptanceCriteria: w.acceptanceCriteria,
      priority: w.priority,
      storyPoints: w.storyPoints,
      effort: w.effort,
      assignedTo: w.assignedTo,
      areaPath: w.areaPath,
      iterationPath: w.iterationPath,
      tags: safeJsonParse<string[]>(w.tagsJson, []),
      parentId: w.parentExternalId,
      hasParent: Boolean(w.parentExternalId),
    }));
  }

  const candidates = workItems.map((w) => ({
    externalId: w.externalId,
    workItemType: w.workItemType,
    title: w.title,
  }));

  const createdResults = [];
  for (const item of workItems) {
    const report = evaluateWorkItem(
      item,
      rules,
      { candidatesForDuplicateCheck: candidates },
      azureProjectId
    );

    if (item.externalId != null) {
      await prisma.validationResult.deleteMany({
        where: {
          azureProjectId,
          externalWorkItemId: item.externalId,
        },
      });
    }

    const saved = await prisma.validationResult.create({
      data: {
        targetType: "EXISTING_AZURE",
        sourceMode,
        azureProjectId,
        externalWorkItemId: item.externalId ?? null,
        workItemType: item.workItemType,
        workItemTitle: item.title,
        qualityScore: report.qualityScore,
        passedCount: report.passedCount,
        errorCount: report.errorCount,
        warningCount: report.warningCount,
        infoCount: report.infoCount,
        duplicateCount: report.duplicateCount,
        duplicateMatchesJson: report.duplicateMatches as unknown as Prisma.InputJsonValue,
        ruleVersionsSnapshotJson:
          report.ruleVersionsSnapshot as unknown as Prisma.InputJsonValue,
        evaluatedById: authResult.actor.id,
        issues: {
          create: report.issues.map((iss) => ({
            ruleId: iss.ruleId,
            ruleCode: iss.ruleCode,
            ruleName: iss.ruleName,
            category: iss.category,
            severity: iss.severity,
            field: iss.field,
            message: iss.message,
            remediationHint: iss.remediationHint,
          })),
        },
      },
      include: { issues: true },
    });

    createdResults.push(saved);
  }

  const avgScore =
    createdResults.length > 0
      ? Math.round(
          createdResults.reduce((acc, r) => acc + r.qualityScore, 0) /
            createdResults.length
        )
      : 0;

  await recordAuditLog({
    actorId: authResult.actor.id,
    actorEmail: authResult.actor.email,
    action: "EXISTING_TICKETS_VALIDATED",
    entityType: "AzureProject",
    entityId: azureProjectId,
    summary: `Validated ${createdResults.length} work items in ${project.name} (${sourceMode}). Average score: ${avgScore}.`,
  });

  return NextResponse.json({
    scannedCount: createdResults.length,
    averageQualityScore: avgScore,
    sourceMode,
    results: createdResults,
  });
}
