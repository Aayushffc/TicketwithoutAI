import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { decryptSecret } from "@/lib/security/encryption";
import { AzureDevOpsClient } from "@/lib/azure/client";
import { safeJsonParse } from "@/lib/utils";

export async function GET(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const { searchParams } = new URL(req.url);
  const projectId = searchParams.get("projectId");
  const externalId = Number(searchParams.get("externalId"));

  if (!projectId || !externalId || Number.isNaN(externalId)) {
    return NextResponse.json(
      { error: "projectId and numeric externalId are required." },
      { status: 400 }
    );
  }

  const project = await prisma.azureProject.findUnique({
    where: { id: projectId },
    include: { connection: true },
  });

  if (!project) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  if (project.connection.mode === "LIVE_AZURE" && project.connection.encryptedSecret) {
    try {
      const pat = decryptSecret(project.connection.encryptedSecret);
      const client = new AzureDevOpsClient({
        organizationUrl: project.connection.organizationUrl,
        organizationName: project.connection.organizationName,
        pat,
        apiVersion: project.connection.apiVersion,
      });
      const items = await client.getWorkItemsByIds([externalId], project.name);
      if (items.length === 0) {
        return NextResponse.json({ error: "Work item not found in Azure." }, { status: 404 });
      }
      const wi = items[0];
      const webUrl = `${project.connection.organizationUrl}/${encodeURIComponent(
        project.name
      )}/_workitems/edit/${wi.id}`;
      return NextResponse.json({
        sourceMode: "LIVE_AZURE",
        ticket: { ...wi, webUrl },
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to load Azure work item." },
        { status: 502 }
      );
    }
  }

  const cached = await prisma.azureWorkItemCache.findFirst({
    where: {
      azureProjectId: projectId,
      externalId,
    },
  });

  if (!cached) {
    return NextResponse.json({ error: "Ticket details not found." }, { status: 404 });
  }

  return NextResponse.json({
    sourceMode: cached.sourceMode,
    ticket: {
      id: cached.externalId,
      workItemType: cached.workItemType,
      title: cached.title,
      description: cached.description ?? "",
      acceptanceCriteria: cached.acceptanceCriteria ?? "",
      state: cached.state,
      priority: cached.priority,
      storyPoints: cached.storyPoints,
      effort: cached.effort,
      assignedTo: cached.assignedTo,
      areaPath: cached.areaPath,
      iterationPath: cached.iterationPath,
      tags: safeJsonParse<string[]>(cached.tagsJson, []),
      parentId: cached.parentExternalId,
      webUrl: cached.url ?? "",
    },
  });
}
