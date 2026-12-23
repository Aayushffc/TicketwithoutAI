import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth-guard";
import {
  getEnvAzureCredentials,
  syncEnvAzureConnection,
} from "@/lib/azure/env-connection";
import { recordAuditLog } from "@/lib/audit/logger";

export async function GET() {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const creds = getEnvAzureCredentials();
  return NextResponse.json({
    configuredInEnv: Boolean(creds),
    organizationName: creds?.organizationName ?? null,
    organizationUrl: creds?.organizationUrl ?? null,
  });
}

export async function POST() {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const result = await syncEnvAzureConnection();
    await recordAuditLog({
      actorId: authResult.actor.id,
      actorEmail: authResult.actor.email,
      action: "ENV_AZURE_CONNECTED",
      entityType: "AzureConnection",
      entityId: result.connection.id,
      summary: `Connected live Azure DevOps org "${result.connection.organizationName}" from .env and synced ${result.projectCount} project(s).`,
    });

    return NextResponse.json({
      connected: true,
      organizationName: result.connection.organizationName,
      projectCount: result.projectCount,
      projects: result.projects.map((p) => p.name),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to connect to Azure DevOps using .env credentials.",
      },
      { status: 502 }
    );
  }
}
