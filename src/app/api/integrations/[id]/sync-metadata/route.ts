import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { decryptSecret } from "@/lib/security/encryption";
import { AzureDevOpsClient } from "@/lib/azure/client";
import { recordAuditLog } from "@/lib/audit/logger";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const { id } = await context.params;
  const conn = await prisma.azureConnection.findUnique({ where: { id } });
  if (!conn) {
    return NextResponse.json({ error: "Connection not found." }, { status: 404 });
  }

  if (conn.mode === "DEMO_SANDBOX") {
    const updated = await prisma.azureConnection.update({
      where: { id: conn.id },
      data: { status: "CONNECTED", lastVerifiedAt: new Date(), lastError: null },
    });
    return NextResponse.json({
      verified: true,
      mode: "DEMO_SANDBOX",
      status: updated.status,
      message: "Demo Sandbox connection active (simulated data).",
    });
  }

  if (!conn.encryptedSecret) {
    return NextResponse.json(
      { error: "No PAT secret stored for this Live Azure connection." },
      { status: 400 }
    );
  }

  try {
    const pat = decryptSecret(conn.encryptedSecret);
    const client = new AzureDevOpsClient({
      organizationUrl: conn.organizationUrl,
      organizationName: conn.organizationName,
      pat,
      apiVersion: conn.apiVersion,
    });
    const probe = await client.testConnection();
    const projects = await client.getProjects();

    // Sync project catalog and metadata
    for (const p of projects) {
      const [props, workItemTypes, areaPaths, iterationPaths] =
        await Promise.all([
          client.getProjectProperties(p.id),
          client.getWorkItemTypes(p.name).catch(() => []),
          client.getAreaPaths(p.name).catch(() => [p.name]),
          client.getIterationPaths(p.name).catch(() => [p.name]),
        ]);

      const savedProj = await prisma.azureProject.upsert({
        where: {
          connectionId_azureProjectId: {
            connectionId: conn.id,
            azureProjectId: p.id,
          },
        },
        update: {
          name: p.name,
          description: p.description ?? null,
          state: p.state,
          visibility: p.visibility,
          processTemplate: props.processTemplate ?? null,
          workItemTypesJson: workItemTypes.map((w) => w.name),
          areaPathsJson: areaPaths,
          iterationPathsJson: iterationPaths,
          lastMetadataSyncAt: new Date(),
        },
        create: {
          connectionId: conn.id,
          azureProjectId: p.id,
          name: p.name,
          description: p.description ?? null,
          state: p.state,
          visibility: p.visibility,
          processTemplate: props.processTemplate ?? null,
          workItemTypesJson: workItemTypes.map((w) => w.name),
          areaPathsJson: areaPaths,
          iterationPathsJson: iterationPaths,
          lastMetadataSyncAt: new Date(),
        },
      });

      await prisma.projectConfiguration.upsert({
        where: { azureProjectId: savedProj.id },
        update: {},
        create: {
          azureProjectId: savedProj.id,
          defaultWorkItemType: workItemTypes.some((w) => w.name === "User Story")
            ? "User Story"
            : workItemTypes[0]?.name ?? "Product Backlog Item",
          defaultAreaPath: areaPaths[0] ?? p.name,
          defaultIterationPath: iterationPaths[0] ?? p.name,
        },
      });
    }

    await prisma.azureConnection.update({
      where: { id: conn.id },
      data: {
        status: "CONNECTED",
        lastVerifiedAt: new Date(),
        lastError: null,
      },
    });

    await recordAuditLog({
      actorId: authResult.actor.id,
      actorEmail: authResult.actor.email,
      action: "AZURE_METADATA_SYNCED",
      entityType: "AzureConnection",
      entityId: conn.id,
      summary: `Verified Live Azure DevOps connection "${conn.name}" and synced ${projects.length} project(s).`,
    });

    return NextResponse.json({
      verified: true,
      mode: "LIVE_AZURE",
      projectCount: projects.length || probe.projectCount,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to verify Live Azure DevOps connection.";
    await prisma.azureConnection.update({
      where: { id: conn.id },
      data: { status: "ERROR", lastError: message },
    });
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
