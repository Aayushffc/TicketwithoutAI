import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { getRegisteredHandlerKeys } from "@/lib/rules/registry";
import { recordAuditLog } from "@/lib/audit/logger";
import type { Prisma } from "@prisma/client";

const createRuleSchema = z.object({
  code: z.string().min(3).max(80),
  name: z.string().min(3).max(140),
  description: z.string().min(5),
  category: z.enum([
    "REQUIRED_FIELD",
    "TITLE_FORMAT",
    "DESCRIPTION_FORMAT",
    "ACCEPTANCE_CRITERIA",
    "ESTIMATION",
    "PRIORITY",
    "HIERARCHY",
    "DUPLICATE_DETECTION",
    "TAGS",
  ]),
  handlerKey: z.string().refine((k) => getRegisteredHandlerKeys().includes(k), {
    message: "Handler key must match a registered TypeScript validator.",
  }),
  azureProjectId: z.string().nullable().optional(),
  applicableWorkItemTypes: z.array(z.string()).min(1),
  enabled: z.boolean().default(true),
  severity: z.enum(["ERROR", "WARNING", "INFO"]).default("ERROR"),
  weight: z.number().int().min(1).max(50).default(10),
  parameters: z.record(z.string(), z.unknown()).default({}),
});

export async function GET() {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const rules = await prisma.validationRule.findMany({
    include: {
      azureProject: { select: { id: true, name: true } },
    },
    orderBy: [{ category: "asc" }, { code: "asc" }],
  });

  return NextResponse.json({
    rules,
    registeredHandlers: getRegisteredHandlerKeys(),
  });
}

export async function POST(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const body = await req.json();
  const parsed = createRuleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid rule configuration", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const created = await prisma.validationRule.create({
    data: {
      code: d.code.toUpperCase().replace(/\s+/g, "_"),
      name: d.name,
      description: d.description,
      category: d.category,
      handlerKey: d.handlerKey,
      azureProjectId: d.azureProjectId || null,
      applicableWorkItemTypesJson: d.applicableWorkItemTypes,
      enabled: d.enabled,
      severity: d.severity,
      weight: d.weight,
      parametersJson: d.parameters as Prisma.InputJsonValue,
      version: 1,
    },
  });

  await recordAuditLog({
    actorId: authResult.actor.id,
    actorEmail: authResult.actor.email,
    action: "VALIDATION_RULE_CREATED",
    entityType: "ValidationRule",
    entityId: created.id,
    summary: `Created validation rule ${created.code} (${created.handlerKey})`,
    after: created,
  });

  return NextResponse.json({ rule: created }, { status: 201 });
}
