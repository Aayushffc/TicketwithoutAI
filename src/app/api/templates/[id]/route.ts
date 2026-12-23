import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { recordAuditLog } from "@/lib/audit/logger";
import type { Prisma } from "@prisma/client";

const updateTemplateSchema = z.object({
  name: z.string().min(2).max(140).optional(),
  titleStructure: z.string().min(2).optional(),
  descriptionStructure: z.string().min(5).optional(),
  acceptanceCriteriaFormat: z
    .enum(["GIVEN_WHEN_THEN", "NUMBERED", "CHECKLIST", "CUSTOM"])
    .optional(),
  acceptanceCriteriaBoilerplate: z.string().nullable().optional(),
  defaultPriority: z.number().int().min(1).max(4).optional(),
  estimationRequired: z.boolean().optional(),
  estimationField: z.string().optional(),
  minEstimate: z.number().nullable().optional(),
  maxEstimate: z.number().nullable().optional(),
  defaultTags: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const { id } = await context.params;
  const existing = await prisma.ticketTemplate.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Template not found." }, { status: 404 });
  }

  const body = await req.json();
  const parsed = updateTemplateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid template update", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const nextVersion = existing.version + 1;

  const updated = await prisma.ticketTemplate.update({
    where: { id },
    data: {
      name: d.name ?? existing.name,
      titleStructure: d.titleStructure ?? existing.titleStructure,
      descriptionStructure: d.descriptionStructure ?? existing.descriptionStructure,
      acceptanceCriteriaFormat:
        d.acceptanceCriteriaFormat ?? existing.acceptanceCriteriaFormat,
      acceptanceCriteriaBoilerplate:
        d.acceptanceCriteriaBoilerplate !== undefined
          ? d.acceptanceCriteriaBoilerplate
          : existing.acceptanceCriteriaBoilerplate,
      defaultPriority: d.defaultPriority ?? existing.defaultPriority,
      estimationRequired:
        d.estimationRequired !== undefined
          ? d.estimationRequired
          : existing.estimationRequired,
      estimationField: d.estimationField ?? existing.estimationField,
      minEstimate: d.minEstimate !== undefined ? d.minEstimate : existing.minEstimate,
      maxEstimate: d.maxEstimate !== undefined ? d.maxEstimate : existing.maxEstimate,
      defaultTagsJson:
        d.defaultTags ?? (existing.defaultTagsJson as Prisma.InputJsonValue),
      isActive: d.isActive !== undefined ? d.isActive : existing.isActive,
      version: nextVersion,
    },
  });

  await recordAuditLog({
    actorId: authResult.actor.id,
    actorEmail: authResult.actor.email,
    action: "TEMPLATE_UPDATED",
    entityType: "TicketTemplate",
    entityId: id,
    summary: `Updated template "${updated.name}" to v${nextVersion}`,
    before: existing,
    after: updated,
  });

  return NextResponse.json({ template: updated });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const { id } = await context.params;
  const existing = await prisma.ticketTemplate.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Template not found." }, { status: 404 });
  }

  await prisma.ticketTemplate.delete({ where: { id } });
  return NextResponse.json({ deleted: true });
}
