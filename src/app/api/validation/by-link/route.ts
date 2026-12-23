import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import {
  getActiveLiveAzureClient,
  parseAzureWorkItemLink,
} from "@/lib/azure/env-connection";
import { evaluateWorkItem } from "@/lib/rules/evaluator";
import type { ValidationRuleConfig } from "@/lib/rules/types";
import { safeJsonParse } from "@/lib/utils";
import { recordAuditLog } from "@/lib/audit/logger";
import type { Prisma } from "@prisma/client";

const validateByLinkSchema = z.object({
  linkOrId: z.string().min(1, "Paste an Azure DevOps work item link or ID."),
  includeChildren: z.boolean().default(true),
});

export async function POST(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const body = await req.json();
  const parsedBody = validateByLinkSchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: "Please provide a valid Azure DevOps ticket/feature URL or ID." },
      { status: 400 }
    );
  }

  const parsedLink = parseAzureWorkItemLink(parsedBody.data.linkOrId);
  if (!parsedLink) {
    return NextResponse.json(
      {
        error:
          "Could not extract a work item ID from that link. Paste a URL like https://dev.azure.com/MechlinTechno/Project/_workitems/edit/123 or #123.",
      },
      { status: 400 }
    );
  }

  const live = await getActiveLiveAzureClient(parsedLink.organizationName);
  if (!live) {
    return NextResponse.json(
      {
        error:
          "No Live Azure DevOps connection is active. Verify AZURE_DEVOPS_ORG and AZURE_DEVOPS_PAT in .env.",
      },
      { status: 400 }
    );
  }

  try {
    const items = await live.client.getWorkItemsByIds(
      [parsedLink.workItemId],
      parsedLink.projectName
    );
    if (items.length === 0) {
      return NextResponse.json(
        { error: `Work item #${parsedLink.workItemId} was not found.` },
        { status: 404 }
      );
    }

    const primary = items[0];
    const teamProjectName =
      parsedLink.projectName ||
      String(primary.rawFields["System.TeamProject"] ?? "");

    // Fetch child work items if this is a Feature/Epic/Story with children
    const childItems =
      parsedBody.data.includeChildren && primary.childIds.length > 0
        ? await live.client
            .getWorkItemsByIds(primary.childIds.slice(0, 25), teamProjectName)
            .catch(() => [])
        : [];

    // Fetch project siblings for duplicate detection
    const siblingScan = teamProjectName
      ? await live.client
          .getProjectWorkItemsPaginated(teamProjectName, { page: 1, pageSize: 50 })
          .catch(() => ({ items: [] }))
      : { items: [] };

    const candidates = siblingScan.items.map((w) => ({
      externalId: w.id,
      workItemType: w.workItemType,
      title: w.title,
      tags: w.tags,
    }));

    // Find matching AzureProject in DB if synced
    const dbProject = teamProjectName
      ? await prisma.azureProject.findFirst({
          where: { name: { equals: teamProjectName, mode: "insensitive" } },
        })
      : null;

    const dbRules = await prisma.validationRule.findMany({
      where: {
        enabled: true,
        OR: [
          { azureProjectId: null },
          ...(dbProject ? [{ azureProjectId: dbProject.id }] : []),
        ],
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
      applicableWorkItemTypes: safeJsonParse<string[]>(
        r.applicableWorkItemTypesJson,
        ["*"]
      ),
      enabled: r.enabled,
      severity: r.severity,
      weight: r.weight,
      parameters: safeJsonParse<Record<string, unknown>>(r.parametersJson, {}),
      version: r.version,
    }));

    const primaryReport = evaluateWorkItem(
      {
        externalId: primary.id,
        workItemType: primary.workItemType,
        title: primary.title,
        description: primary.description,
        acceptanceCriteria: primary.acceptanceCriteria,
        priority: primary.priority,
        storyPoints: primary.storyPoints,
        effort: primary.effort,
        assignedTo: primary.assignedTo,
        areaPath: primary.areaPath,
        iterationPath: primary.iterationPath,
        tags: primary.tags,
        parentId: primary.parentId,
        hasParent: Boolean(primary.parentId),
        customFields: primary.rawFields,
      },
      rules,
      { candidatesForDuplicateCheck: candidates },
      dbProject?.id
    );

    const childReports = childItems.map((child) => ({
      workItem: child,
      report: evaluateWorkItem(
        {
          externalId: child.id,
          workItemType: child.workItemType,
          title: child.title,
          description: child.description,
          acceptanceCriteria: child.acceptanceCriteria,
          priority: child.priority,
          storyPoints: child.storyPoints,
          effort: child.effort,
          assignedTo: child.assignedTo,
          areaPath: child.areaPath,
          iterationPath: child.iterationPath,
          tags: child.tags,
          parentId: child.parentId,
          hasParent: Boolean(child.parentId),
          parentWorkItemType: primary.workItemType,
        },
        rules,
        { candidatesForDuplicateCheck: candidates },
        dbProject?.id
      ),
    }));

    if (dbProject) {
      await prisma.validationResult.deleteMany({
        where: {
          azureProjectId: dbProject.id,
          externalWorkItemId: primary.id,
        },
      });

      await prisma.validationResult.create({
        data: {
          targetType: "EXISTING_AZURE",
          sourceMode: "LIVE_AZURE",
          azureProjectId: dbProject.id,
          externalWorkItemId: primary.id,
          workItemType: primary.workItemType,
          workItemTitle: primary.title,
          qualityScore: primaryReport.qualityScore,
          passedCount: primaryReport.passedCount,
          errorCount: primaryReport.errorCount,
          warningCount: primaryReport.warningCount,
          infoCount: primaryReport.infoCount,
          duplicateCount: primaryReport.duplicateCount,
          duplicateMatchesJson:
            primaryReport.duplicateMatches as unknown as Prisma.InputJsonValue,
          ruleVersionsSnapshotJson:
            primaryReport.ruleVersionsSnapshot as unknown as Prisma.InputJsonValue,
          evaluatedById: authResult.actor.id,
          issues: {
            create: primaryReport.issues.map((iss) => ({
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
      });
    }

    await recordAuditLog({
      actorId: authResult.actor.id,
      actorEmail: authResult.actor.email,
      action: "LINK_VALIDATION_RUN",
      entityType: "AzureWorkItem",
      entityId: String(primary.id),
      summary: `Validated live Azure ${primary.workItemType} #${primary.id} (${teamProjectName}) via link — score ${primaryReport.qualityScore}/100.`,
    });

    return NextResponse.json({
      organizationName: live.organizationName,
      projectName: teamProjectName,
      workItem: primary,
      report: primaryReport,
      children: childReports,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to fetch and validate Azure work item.",
      },
      { status: 502 }
    );
  }
}
