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
  const workItemType = searchParams.get("workItemType");
  const state = searchParams.get("state");
  const search = searchParams.get("search")?.trim().toLowerCase() ?? "";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1"));
  const pageSize = Math.min(100, Math.max(1, Number(searchParams.get("pageSize") ?? "25")));

  const project = projectId
    ? await prisma.azureProject.findUnique({
        where: { id: projectId },
        include: { connection: true },
      })
    : await prisma.azureProject.findFirst({
        include: { connection: true },
        orderBy: { name: "asc" },
      });

  if (!project) {
    return NextResponse.json({
      project: null,
      sourceMode: "DEMO_SANDBOX",
      items: [],
      totalIds: 0,
      page,
      pageSize,
    });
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

      const result = await client.getProjectWorkItemsPaginated(project.name, {
        workItemTypes: workItemType ? [workItemType] : undefined,
        states: state ? [state] : undefined,
        page,
        pageSize,
      });

      const filtered = search
        ? result.items.filter(
            (i) =>
              i.title.toLowerCase().includes(search) ||
              String(i.id).includes(search)
          )
        : result.items;

      return NextResponse.json({
        project,
        sourceMode: "LIVE_AZURE",
        items: filtered,
        totalIds: result.totalIds,
        page: result.page,
        pageSize: result.pageSize,
      });
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Failed to retrieve work items from Live Azure DevOps.",
        },
        { status: 502 }
      );
    }
  }

  // DEMO_SANDBOX mode
  const allSandbox = await prisma.azureWorkItemCache.findMany({
    where: {
      azureProjectId: project.id,
      sourceMode: "DEMO_SANDBOX",
      ...(workItemType ? { workItemType } : {}),
      ...(state ? { state } : {}),
    },
    orderBy: { externalId: "asc" },
  });

  const filtered = search
    ? allSandbox.filter(
        (i) =>
          i.title.toLowerCase().includes(search) ||
          String(i.externalId).includes(search)
      )
    : allSandbox;

  const start = (page - 1) * pageSize;
  const paged = filtered.slice(start, start + pageSize).map((w) => ({
    id: w.externalId,
    rev: 1,
    url: w.url ?? "",
    workItemType: w.workItemType,
    title: w.title,
    description: w.description ?? "",
    acceptanceCriteria: w.acceptanceCriteria ?? "",
    state: w.state,
    priority: w.priority,
    storyPoints: w.storyPoints,
    effort: w.effort,
    assignedTo: w.assignedTo,
    areaPath: w.areaPath,
    iterationPath: w.iterationPath,
    tags: safeJsonParse<string[]>(w.tagsJson, []),
    parentId: w.parentExternalId,
    childIds: [],
  }));

  return NextResponse.json({
    project,
    sourceMode: "DEMO_SANDBOX",
    items: paged,
    totalIds: filtered.length,
    page,
    pageSize,
  });
}
