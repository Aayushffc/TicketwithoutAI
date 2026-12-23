import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { decryptSecret } from "@/lib/security/encryption";
import { AzureDevOpsClient } from "@/lib/azure/client";
import { recordAuditLog } from "@/lib/audit/logger";

export async function POST(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const body = await req.json().catch(() => ({}));
  const azureProjectId =
    typeof body?.azureProjectId === "string" ? body.azureProjectId : undefined;

  const mappings = await prisma.azureWorkItemMapping.findMany({
    where: azureProjectId ? { azureProjectId } : undefined,
    include: {
      azureConnection: true,
      azureProject: true,
    },
    take: 200,
  });

  if (mappings.length === 0) {
    return NextResponse.json({ updatedCount: 0, states: [] });
  }

  let updatedCount = 0;
  const states: Array<{ azureWorkItemId: number; state: string; sourceMode: string }> =
    [];

  // Group by connection & project for batched Azure REST API calls
  const liveMappings = mappings.filter(
    (m) =>
      m.sourceMode === "LIVE_AZURE" && Boolean(m.azureConnection.encryptedSecret)
  );

  if (liveMappings.length > 0) {
    const conn = liveMappings[0].azureConnection;
    const pat = decryptSecret(conn.encryptedSecret!);
    const client = new AzureDevOpsClient({
      organizationUrl: conn.organizationUrl,
      organizationName: conn.organizationName,
      pat,
      apiVersion: conn.apiVersion,
    });

    const ids = liveMappings.map((m) => m.azureWorkItemId);
    const liveItems = await client.getWorkItemsByIds(ids);

    for (const item of liveItems) {
      const mapping = liveMappings.find((m) => m.azureWorkItemId === item.id);
      if (!mapping) continue;
      await prisma.azureWorkItemCache.upsert({
        where: {
          azureProjectId_externalId_sourceMode: {
            azureProjectId: mapping.azureProjectId,
            externalId: item.id,
            sourceMode: "LIVE_AZURE",
          },
        },
        update: {
          state: item.state,
          title: item.title,
          assignedTo: item.assignedTo,
          fetchedAt: new Date(),
        },
        create: {
          azureProjectId: mapping.azureProjectId,
          externalId: item.id,
          sourceMode: "LIVE_AZURE",
          workItemType: item.workItemType,
          title: item.title,
          description: item.description,
          acceptanceCriteria: item.acceptanceCriteria,
          state: item.state,
          priority: item.priority,
          storyPoints: item.storyPoints,
          effort: item.effort,
          assignedTo: item.assignedTo,
          areaPath: item.areaPath,
          iterationPath: item.iterationPath,
          tagsJson: item.tags,
          parentExternalId: item.parentId,
          url: item.url,
        },
      });
      updatedCount++;
      states.push({
        azureWorkItemId: item.id,
        state: item.state,
        sourceMode: "LIVE_AZURE",
      });
    }
  }

  // Also return states for DEMO_SANDBOX mappings from AzureWorkItemCache
  const sandboxMappings = mappings.filter((m) => m.sourceMode === "DEMO_SANDBOX");
  if (sandboxMappings.length > 0) {
    const cached = await prisma.azureWorkItemCache.findMany({
      where: {
        sourceMode: "DEMO_SANDBOX",
        externalId: { in: sandboxMappings.map((m) => m.azureWorkItemId) },
      },
    });
    for (const c of cached) {
      states.push({
        azureWorkItemId: c.externalId,
        state: c.state,
        sourceMode: "DEMO_SANDBOX",
      });
      updatedCount++;
    }
  }

  await recordAuditLog({
    actorId: authResult.actor.id,
    actorEmail: authResult.actor.email,
    action: "AZURE_STATES_SYNCHRONIZED",
    entityType: "AzureWorkItemMapping",
    entityId: azureProjectId ?? "ALL",
    summary: `Synchronized work item states for ${updatedCount} mapped ticket(s).`,
  });

  return NextResponse.json({ updatedCount, states });
}
