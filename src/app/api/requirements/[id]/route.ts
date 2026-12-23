import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { recordAuditLog } from "@/lib/audit/logger";
import type { Prisma } from "@prisma/client";

const updateRequirementSchema = z.object({
  title: z.string().min(3).max(200).optional(),
  description: z.string().min(10).optional(),
  azureProjectId: z.string().optional(),
  requirementType: z.string().optional(),
  businessObjective: z.string().min(5).optional(),
  expectedBehaviour: z.string().min(5).optional(),
  scope: z.string().min(5).optional(),
  outOfScope: z.string().nullable().optional(),
  priority: z.number().int().min(1).max(4).optional(),
  targetRelease: z.string().nullable().optional(),
  additionalNotes: z.string().nullable().optional(),
  structuredDataJson: z.record(z.string(), z.unknown()).optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const { id } = await context.params;
  const requirement = await prisma.requirement.findUnique({
    where: { id },
    include: {
      azureProject: true,
      createdBy: { select: { id: true, name: true, email: true } },
      generationBatches: { orderBy: { createdAt: "desc" } },
    },
  });

  if (!requirement) {
    return NextResponse.json({ error: "Requirement not found." }, { status: 404 });
  }

  return NextResponse.json({ requirement });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const { id } = await context.params;
  const existing = await prisma.requirement.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Requirement not found." }, { status: 404 });
  }

  const body = await req.json();
  const parsed = updateRequirementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const nextVersion = existing.version + 1;

  const updated = await prisma.requirement.update({
    where: { id },
    data: {
      title: d.title ?? existing.title,
      description: d.description ?? existing.description,
      azureProjectId: d.azureProjectId ?? existing.azureProjectId,
      requirementType: d.requirementType ?? existing.requirementType,
      businessObjective: d.businessObjective ?? existing.businessObjective,
      expectedBehaviour: d.expectedBehaviour ?? existing.expectedBehaviour,
      scope: d.scope ?? existing.scope,
      outOfScope: d.outOfScope !== undefined ? d.outOfScope : existing.outOfScope,
      priority: d.priority ?? existing.priority,
      targetRelease:
        d.targetRelease !== undefined ? d.targetRelease : existing.targetRelease,
      additionalNotes:
        d.additionalNotes !== undefined ? d.additionalNotes : existing.additionalNotes,
      structuredDataJson:
        d.structuredDataJson !== undefined
          ? (d.structuredDataJson as Prisma.InputJsonValue)
          : (existing.structuredDataJson as Prisma.InputJsonValue | undefined),
      version: nextVersion,
    },
    include: {
      azureProject: { select: { id: true, name: true } },
    },
  });

  await recordAuditLog({
    actorId: authResult.actor.id,
    actorEmail: authResult.actor.email,
    action: "REQUIREMENT_UPDATED",
    entityType: "Requirement",
    entityId: id,
    summary: `Updated requirement ${updated.code} to v${nextVersion}`,
    before: { title: existing.title, priority: existing.priority },
    after: { title: updated.title, priority: updated.priority },
  });

  return NextResponse.json({ requirement: updated });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const { id } = await context.params;
  const existing = await prisma.requirement.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Requirement not found." }, { status: 404 });
  }

  await prisma.requirement.delete({ where: { id } });

  await recordAuditLog({
    actorId: authResult.actor.id,
    actorEmail: authResult.actor.email,
    action: "REQUIREMENT_DELETED",
    entityType: "Requirement",
    entityId: id,
    summary: `Deleted requirement ${existing.code}: ${existing.title}`,
  });

  return NextResponse.json({ deleted: true });
}
