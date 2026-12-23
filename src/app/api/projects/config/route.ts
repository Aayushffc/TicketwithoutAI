import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { recordAuditLog } from "@/lib/audit/logger";

const updateConfigSchema = z.object({
  azureProjectId: z.string(),
  defaultWorkItemType: z.string().min(1),
  defaultAreaPath: z.string().nullable().optional(),
  defaultIterationPath: z.string().nullable().optional(),
  defaultGenerationStrategy: z.string().min(1),
  minQualityScore: z.number().int().min(0).max(100),
  duplicateThreshold: z.number().min(0.1).max(1),
  enforceApprovalBeforeSync: z.boolean(),
  requiredTags: z.array(z.string()).default([]),
});

export async function GET() {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const projects = await prisma.azureProject.findMany({
    include: {
      connection: { select: { id: true, name: true, mode: true, status: true } },
      configuration: true,
    },
    orderBy: { name: "asc" },
  });

  return NextResponse.json({ projects });
}

export async function PATCH(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const body = await req.json();
  const parsed = updateConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid project configuration", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const before = await prisma.projectConfiguration.findUnique({
    where: { azureProjectId: d.azureProjectId },
  });

  const updated = await prisma.projectConfiguration.upsert({
    where: { azureProjectId: d.azureProjectId },
    update: {
      defaultWorkItemType: d.defaultWorkItemType,
      defaultAreaPath: d.defaultAreaPath ?? null,
      defaultIterationPath: d.defaultIterationPath ?? null,
      defaultGenerationStrategy: d.defaultGenerationStrategy,
      minQualityScore: d.minQualityScore,
      duplicateThreshold: d.duplicateThreshold,
      enforceApprovalBeforeSync: d.enforceApprovalBeforeSync,
      requiredTagsJson: d.requiredTags,
    },
    create: {
      azureProjectId: d.azureProjectId,
      defaultWorkItemType: d.defaultWorkItemType,
      defaultAreaPath: d.defaultAreaPath ?? null,
      defaultIterationPath: d.defaultIterationPath ?? null,
      defaultGenerationStrategy: d.defaultGenerationStrategy,
      minQualityScore: d.minQualityScore,
      duplicateThreshold: d.duplicateThreshold,
      enforceApprovalBeforeSync: d.enforceApprovalBeforeSync,
      requiredTagsJson: d.requiredTags,
    },
  });

  await recordAuditLog({
    actorId: authResult.actor.id,
    actorEmail: authResult.actor.email,
    action: "PROJECT_CONFIG_UPDATED",
    entityType: "ProjectConfiguration",
    entityId: updated.id,
    summary: `Updated configuration for Azure Project ${d.azureProjectId}`,
    before,
    after: updated,
  });

  return NextResponse.json({ configuration: updated });
}
