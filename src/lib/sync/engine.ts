import { AzureDevOpsClient } from "@/lib/azure/client";
import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/security/encryption";
import { recordAuditLog } from "@/lib/audit/logger";
import { safeJsonParse } from "@/lib/utils";
import type { IntegrationMode, Prisma } from "@prisma/client";

export interface ProposalEdge {
  parentItemId: string;
  childItemId: string;
}

/**
 * Deterministic parent-first topological sort (Kahn's algorithm).
 * Ensures every parent work item is created before its children.
 */
export function sortProposalsParentFirst<T extends { id: string; orderIndex: number }>(
  items: T[],
  edges: ProposalEdge[]
): T[] {
  const itemMap = new Map(items.map((item) => [item.id, item]));
  const inDegree = new Map<string, number>();
  const childrenMap = new Map<string, string[]>();

  for (const item of items) {
    inDegree.set(item.id, 0);
    childrenMap.set(item.id, []);
  }

  for (const edge of edges) {
    if (!itemMap.has(edge.parentItemId) || !itemMap.has(edge.childItemId)) {
      continue;
    }
    childrenMap.get(edge.parentItemId)!.push(edge.childItemId);
    inDegree.set(edge.childItemId, (inDegree.get(edge.childItemId) ?? 0) + 1);
  }

  const queue: T[] = items
    .filter((item) => (inDegree.get(item.id) ?? 0) === 0)
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const ordered: T[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    ordered.push(current);

    const children = childrenMap.get(current.id) ?? [];
    for (const childId of children) {
      const nextDegree = (inDegree.get(childId) ?? 1) - 1;
      inDegree.set(childId, nextDegree);
      if (nextDegree === 0) {
        const childObj = itemMap.get(childId);
        if (childObj) {
          queue.push(childObj);
          queue.sort((a, b) => a.orderIndex - b.orderIndex);
        }
      }
    }
  }

  if (ordered.length < items.length) {
    const seen = new Set(ordered.map((i) => i.id));
    const remaining = items
      .filter((i) => !seen.has(i.id))
      .sort((a, b) => a.orderIndex - b.orderIndex);
    ordered.push(...remaining);
  }

  return ordered;
}

export function buildIdempotencyKey(batchId: string, proposedWorkItemId: string): string {
  return `${batchId}:${proposedWorkItemId}`;
}

export function resolveSupportedAzureWorkItemType(
  requestedType: string,
  supportedTypes: string[]
): string {
  if (!supportedTypes || supportedTypes.length === 0) {
    return requestedType;
  }

  const exact = supportedTypes.find(
    (t) => t.toLowerCase() === requestedType.toLowerCase()
  );
  if (exact) return exact;

  const fallbackMap: Record<string, string[]> = {
    "QA Task": ["Task", "Test Case"],
    "User Story": ["Product Backlog Item", "Issue", "Task"],
    "Product Backlog Item": ["User Story", "Issue", "Task"],
    "Technical Debt": ["User Story", "Product Backlog Item", "Task"],
    Enhancement: ["User Story", "Product Backlog Item", "Feature"],
  };

  const candidates = fallbackMap[requestedType] ?? ["Task", "User Story"];
  for (const cand of candidates) {
    const found = supportedTypes.find(
      (t) => t.toLowerCase() === cand.toLowerCase()
    );
    if (found) return found;
  }

  return supportedTypes[0] ?? requestedType;
}

export async function executeBatchSynchronization(params: {
  batchId: string;
  triggeredById: string;
  triggeredByEmail?: string | null;
}) {
  const batch = await prisma.generationBatch.findUnique({
    where: { id: params.batchId },
    include: {
      azureProject: {
        include: { connection: true },
      },
      proposedItems: {
        include: { azureMapping: true },
        orderBy: { orderIndex: "asc" },
      },
      relationships: true,
      approvals: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  if (!batch) {
    throw new Error("Generation batch not found.");
  }

  const latestApproval = batch.approvals[0];
  if (!latestApproval || latestApproval.decision !== "APPROVED") {
    throw new Error(
      "Approval is required before synchronizing work items to Azure Boards."
    );
  }

  const itemsToSync = batch.proposedItems.filter(
    (item) => item.approvalStatus === "APPROVED"
  );

  if (itemsToSync.length === 0) {
    throw new Error("No approved work items found in this batch to synchronize.");
  }

  const connection = batch.azureProject.connection;
  const sourceMode: IntegrationMode = connection.mode;

  let azureClient: AzureDevOpsClient | null = null;
  if (sourceMode === "LIVE_AZURE") {
    const envOrg = process.env.AZURE_DEVOPS_ORG?.trim();
    const envPat = process.env.AZURE_DEVOPS_PAT?.trim();
    const pat =
      envPat &&
      envOrg &&
      envOrg.toLowerCase() === connection.organizationName.toLowerCase()
        ? envPat
        : connection.encryptedSecret
        ? decryptSecret(connection.encryptedSecret)
        : "";

    if (!pat) {
      throw new Error(
        "Live Azure connection is missing credentials. Update AZURE_DEVOPS_PAT or reconnect in Azure Integration."
      );
    }

    azureClient = new AzureDevOpsClient({
      organizationUrl: connection.organizationUrl,
      organizationName: connection.organizationName,
      pat,
      apiVersion: connection.apiVersion,
    });
  }

  const supportedProjectTypes = safeJsonParse<string[]>(
    batch.azureProject.workItemTypesJson,
    []
  );

  const job = await prisma.synchronizationJob.create({
    data: {
      batchId: batch.id,
      approvalId: latestApproval.id,
      azureProjectId: batch.azureProjectId,
      sourceMode,
      status: "RUNNING",
      totalItems: itemsToSync.length,
      triggeredById: params.triggeredById,
    },
  });

  await prisma.generationBatch.update({
    where: { id: batch.id },
    data: { status: "SYNCING" },
  });

  const sortedItems = sortProposalsParentFirst(
    itemsToSync,
    batch.relationships.map((r) => ({
      parentItemId: r.parentItemId,
      childItemId: r.childItemId,
    }))
  );

  const parentLookupByChildId = new Map<string, string>();
  for (const rel of batch.relationships) {
    parentLookupByChildId.set(rel.childItemId, rel.parentItemId);
  }

  const resolvedAzureIdByProposal = new Map<string, number>();
  for (const item of itemsToSync) {
    if (item.azureMapping?.azureWorkItemId) {
      resolvedAzureIdByProposal.set(item.id, item.azureMapping.azureWorkItemId);
    }
  }

  let succeededItems = 0;
  let failedItems = 0;
  let skippedItems = 0;
  const errors: string[] = [];
  const itemsLog: Array<{
    tempKey: string;
    workItemType: string;
    status: string;
    azureWorkItemId?: number | null;
    error?: string;
  }> = [];

  for (const item of sortedItems) {
    const idempotencyKey = buildIdempotencyKey(batch.id, item.id);
    const parentProposalId = parentLookupByChildId.get(item.id);
    const parentAzureId = parentProposalId
      ? resolvedAzureIdByProposal.get(parentProposalId) ?? null
      : null;

    const existingMapping = await prisma.azureWorkItemMapping.findUnique({
      where: { idempotencyKey },
    });

    if (existingMapping) {
      resolvedAzureIdByProposal.set(item.id, existingMapping.azureWorkItemId);

      if (parentAzureId && !existingMapping.linkEstablished) {
        try {
          if (azureClient) {
            await azureClient.addParentRelationship(
              existingMapping.azureWorkItemId,
              parentAzureId
            );
          }
          await prisma.azureWorkItemMapping.update({
            where: { id: existingMapping.id },
            data: {
              parentAzureId,
              linkEstablished: true,
              lastSyncedAt: new Date(),
            },
          });
          itemsLog.push({
            tempKey: item.tempKey,
            workItemType: item.workItemType,
            status: "LINKED",
            azureWorkItemId: existingMapping.azureWorkItemId,
          });
          succeededItems++;
          continue;
        } catch (linkErr) {
          const errMsg =
            linkErr instanceof Error ? linkErr.message : "Failed to link parent work item";
          failedItems++;
          errors.push(`${item.tempKey}: ${errMsg}`);
          itemsLog.push({
            tempKey: item.tempKey,
            workItemType: item.workItemType,
            status: "FAILED",
            azureWorkItemId: existingMapping.azureWorkItemId,
            error: errMsg,
          });
          continue;
        }
      }

      skippedItems++;
      itemsLog.push({
        tempKey: item.tempKey,
        workItemType: item.workItemType,
        status: "SKIPPED_ALREADY_SYNCED",
        azureWorkItemId: existingMapping.azureWorkItemId,
      });
      continue;
    }

    if (parentProposalId && !parentAzureId) {
      const msg = "Skipped because parent item failed to synchronize first.";
      failedItems++;
      errors.push(`${item.tempKey}: ${msg}`);
      itemsLog.push({
        tempKey: item.tempKey,
        workItemType: item.workItemType,
        status: "FAILED",
        error: msg,
      });
      continue;
    }

    const tags = safeJsonParse<string[]>(item.tagsJson, []);

    try {
      let createdExternalId: number;
      let createdUrl: string;

      if (sourceMode === "LIVE_AZURE" && azureClient) {
        const targetType = resolveSupportedAzureWorkItemType(
          item.workItemType,
          supportedProjectTypes
        );
        const created = await azureClient.createWorkItem(batch.azureProject.name, {
          workItemType: targetType,
          title: item.title,
          description: item.description,
          acceptanceCriteria: item.acceptanceCriteria ?? undefined,
          priority: item.priority,
          storyPoints: item.storyPoints,
          effort: item.effort,
          areaPath: item.areaPath,
          iterationPath: item.iterationPath,
          assignedTo: item.assignedTo,
          tags,
          parentWorkItemId: parentAzureId,
        });
        createdExternalId = created.id;
        createdUrl = created.url;
      } else {
        const maxCache = await prisma.azureWorkItemCache.aggregate({
          where: {
            azureProjectId: batch.azureProjectId,
            sourceMode: "DEMO_SANDBOX",
          },
          _max: { externalId: true },
        });
        createdExternalId = (maxCache._max.externalId ?? 9000) + 1;
        createdUrl = `${connection.organizationUrl}/${encodeURIComponent(
          batch.azureProject.name
        )}/_workitems/edit/${createdExternalId}`;

        await prisma.azureWorkItemCache.create({
          data: {
            azureProjectId: batch.azureProjectId,
            externalId: createdExternalId,
            sourceMode: "DEMO_SANDBOX",
            workItemType: item.workItemType,
            title: item.title,
            description: item.description,
            acceptanceCriteria: item.acceptanceCriteria,
            state: "New",
            priority: item.priority,
            storyPoints: item.storyPoints,
            effort: item.effort,
            assignedTo: item.assignedTo,
            areaPath: item.areaPath ?? batch.azureProject.name,
            iterationPath: item.iterationPath ?? batch.azureProject.name,
            tagsJson: tags,
            parentExternalId: parentAzureId,
            url: createdUrl,
          },
        });
      }

      resolvedAzureIdByProposal.set(item.id, createdExternalId);

      await prisma.azureWorkItemMapping.create({
        data: {
          proposedWorkItemId: item.id,
          idempotencyKey,
          azureConnectionId: connection.id,
          azureProjectId: batch.azureProjectId,
          sourceMode,
          azureWorkItemId: createdExternalId,
          azureWorkItemUrl: createdUrl,
          workItemType: item.workItemType,
          parentAzureId,
          linkEstablished: parentProposalId ? Boolean(parentAzureId) : true,
        },
      });

      itemsLog.push({
        tempKey: item.tempKey,
        workItemType: item.workItemType,
        status: parentAzureId ? "LINKED" : "CREATED",
        azureWorkItemId: createdExternalId,
      });

      succeededItems++;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "Unknown sync error";
      failedItems++;
      errors.push(`${item.tempKey}: ${errMsg}`);
      itemsLog.push({
        tempKey: item.tempKey,
        workItemType: item.workItemType,
        status: "FAILED",
        error: errMsg,
      });
    }
  }

  const finalJobStatus =
    failedItems === 0
      ? "COMPLETED"
      : succeededItems > 0 || skippedItems > 0
      ? "PARTIAL_FAILURE"
      : "FAILED";

  const finalBatchStatus =
    failedItems === 0 ? "SYNCED" : "SYNC_PARTIAL_FAILURE";

  const updatedJob = await prisma.synchronizationJob.update({
    where: { id: job.id },
    data: {
      status: finalJobStatus,
      succeededItems,
      failedItems,
      skippedItems,
      errorSummary: errors.length > 0 ? errors.join(" | ") : null,
      itemsLogJson: itemsLog as unknown as Prisma.InputJsonValue,
      completedAt: new Date(),
    },
  });

  await prisma.generationBatch.update({
    where: { id: batch.id },
    data: { status: finalBatchStatus },
  });

  await recordAuditLog({
    actorId: params.triggeredById,
    actorEmail: params.triggeredByEmail,
    action: "AZURE_SYNC_EXECUTED",
    entityType: "SynchronizationJob",
    entityId: updatedJob.id,
    summary: `Synchronized batch ${batch.batchCode} (${sourceMode}): ${succeededItems} succeeded, ${skippedItems} skipped, ${failedItems} failed.`,
    after: { status: finalJobStatus, succeededItems, skippedItems, failedItems },
  });

  return updatedJob;
}
