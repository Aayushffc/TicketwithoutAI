import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { getRegisteredHandlerKeys } from "@/lib/rules/registry";
import { recordAuditLog } from "@/lib/audit/logger";
import type { Prisma } from "@prisma/client";

const updateRuleSchema = z.object({
  name: z.string().min(3).max(140).optional(),
  description: z.string().min(5).optional(),
  handlerKey: z
    .string()
    .refine((k) => getRegisteredHandlerKeys().includes(k))
    .optional(),
  azureProjectId: z.string().nullable().optional(),
  applicableWorkItemTypes: z.array(z.string()).min(1).optional(),
  enabled: z.boolean().optional(),
  severity: z.enum(["ERROR", "WARNING", "INFO"]).optional(),
  weight: z.number().int().min(1).max(50).optional(),
  parameters: z.record(z.string(), z.unknown()).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const { id } = await context.params;
  const existing = await prisma.validationRule.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Rule not found." }, { status: 404 });
  }

  const body = await req.json();
  const parsed = updateRuleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid rule update", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const updated = await prisma.validationRule.update({
    where: { id },
    data: {
      name: d.name ?? existing.name,
      description: d.description ?? existing.description,
      handlerKey: d.handlerKey ?? existing.handlerKey,
      azureProjectId:
        d.azureProjectId !== undefined ? d.azureProjectId : existing.azureProjectId,
      applicableWorkItemTypesJson:
        d.applicableWorkItemTypes ??
        (existing.applicableWorkItemTypesJson as Prisma.InputJsonValue),
      enabled: d.enabled !== undefined ? d.enabled : existing.enabled,
      severity: d.severity ?? existing.severity,
      weight: d.weight ?? existing.weight,
      parametersJson:
        d.parameters !== undefined
          ? (d.parameters as Prisma.InputJsonValue)
          : (existing.parametersJson as Prisma.InputJsonValue),
      version: existing.version + 1,
    },
  });

  await recordAuditLog({
    actorId: authResult.actor.id,
    actorEmail: authResult.actor.email,
    action: "VALIDATION_RULE_UPDATED",
    entityType: "ValidationRule",
    entityId: id,
    summary: `Updated rule ${updated.code} to v${updated.version} (enabled=${updated.enabled})`,
    before: existing,
    after: updated,
  });

  return NextResponse.json({ rule: updated });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const { id } = await context.params;
  const existing = await prisma.validationRule.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Rule not found." }, { status: 404 });
  }

  await prisma.validationRule.delete({ where: { id } });
  await recordAuditLog({
    actorId: authResult.actor.id,
    actorEmail: authResult.actor.email,
    action: "VALIDATION_RULE_DELETED",
    entityType: "ValidationRule",
    entityId: id,
    summary: `Deleted rule ${existing.code}`,
    before: existing,
  });

  return NextResponse.json({ deleted: true });
}
