import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { encryptSecret, maskSecret } from "@/lib/security/encryption";
import { AzureDevOpsClient } from "@/lib/azure/client";
import { recordAuditLog } from "@/lib/audit/logger";

const createConnectionSchema = z.object({
  name: z.string().min(2).max(120),
  mode: z.enum(["LIVE_AZURE", "DEMO_SANDBOX"]).default("LIVE_AZURE"),
  organizationUrl: z.string().optional(),
  organizationName: z.string().min(1).max(120),
  pat: z.string().optional(),
  apiVersion: z.string().default("7.1"),
  isDefault: z.boolean().default(false),
});

export async function GET() {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const connections = await prisma.azureConnection.findMany({
    include: {
      projects: {
        include: { configuration: true },
        orderBy: { name: "asc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // NEVER expose encryptedSecret to the browser
  const sanitized = connections.map((c) => ({
    id: c.id,
    name: c.name,
    mode: c.mode,
    organizationUrl: c.organizationUrl,
    organizationName: c.organizationName,
    apiVersion: c.apiVersion,
    status: c.status,
    lastVerifiedAt: c.lastVerifiedAt,
    lastError: c.lastError,
    isDefault: c.isDefault,
    hasSecretConfigured: Boolean(c.encryptedSecret),
    maskedSecret: c.encryptedSecret ? maskSecret("configured-pat") : "None",
    projects: c.projects,
    createdAt: c.createdAt,
  }));

  return NextResponse.json({ connections: sanitized });
}

export async function POST(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const body = await req.json();
    const parsed = createConnectionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid connection payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const resolvedOrgUrl = (
      data.organizationUrl?.trim() ||
      `https://dev.azure.com/${encodeURIComponent(data.organizationName.trim())}`
    ).replace(/\/+$/, "");

    if (data.mode === "LIVE_AZURE" && (!data.pat || !data.pat.trim())) {
      return NextResponse.json(
        { error: "A Personal Access Token (PAT) is required for Live Azure DevOps connections." },
        { status: 400 }
      );
    }

    let status: "CONNECTED" | "DISCONNECTED" | "ERROR" = "DISCONNECTED";
    let lastError: string | null = null;
    let lastVerifiedAt: Date | null = null;

    if (data.mode === "LIVE_AZURE" && data.pat) {
      try {
        const client = new AzureDevOpsClient({
          organizationUrl: resolvedOrgUrl,
          organizationName: data.organizationName.trim(),
          pat: data.pat.trim(),
          apiVersion: data.apiVersion,
        });
        await client.testConnection();
        status = "CONNECTED";
        lastVerifiedAt = new Date();
      } catch (err) {
        status = "ERROR";
        lastError = err instanceof Error ? err.message : "Failed to verify Azure DevOps connection.";
      }
    } else {
      status = "CONNECTED";
      lastVerifiedAt = new Date();
    }

    if (data.isDefault) {
      await prisma.azureConnection.updateMany({
        data: { isDefault: false },
      });
    }

    const created = await prisma.azureConnection.create({
      data: {
        name: data.name,
        mode: data.mode,
        organizationUrl: resolvedOrgUrl,
        organizationName: data.organizationName.trim(),
        encryptedSecret:
          data.mode === "LIVE_AZURE" && data.pat
            ? encryptSecret(data.pat.trim())
            : null,
        apiVersion: data.apiVersion,
        status,
        lastVerifiedAt,
        lastError,
        isDefault: data.isDefault,
      },
    });

    await recordAuditLog({
      actorId: authResult.actor.id,
      actorEmail: authResult.actor.email,
      action: "AZURE_CONNECTION_CREATED",
      entityType: "AzureConnection",
      entityId: created.id,
      summary: `Created ${created.mode} connection "${created.name}" (${created.status})`,
      after: {
        id: created.id,
        name: created.name,
        mode: created.mode,
        organizationUrl: created.organizationUrl,
        status: created.status,
      },
    });

    return NextResponse.json(
      {
        connection: {
          id: created.id,
          name: created.name,
          mode: created.mode,
          organizationUrl: created.organizationUrl,
          organizationName: created.organizationName,
          status: created.status,
          lastError: created.lastError,
          lastVerifiedAt: created.lastVerifiedAt,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create connection" },
      { status: 500 }
    );
  }
}
