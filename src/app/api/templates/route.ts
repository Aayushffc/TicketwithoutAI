import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { recordAuditLog } from "@/lib/audit/logger";

const createTemplateSchema = z.object({
  name: z.string().min(2).max(140),
  workItemType: z.string().min(2),
  azureProjectId: z.string().nullable().optional(),
  description: z.string().optional().nullable(),
  titleStructure: z.string().min(2),
  descriptionStructure: z.string().min(5),
  acceptanceCriteriaFormat: z.enum([
    "GIVEN_WHEN_THEN",
    "NUMBERED",
    "CHECKLIST",
    "CUSTOM",
  ]),
  acceptanceCriteriaBoilerplate: z.string().optional().nullable(),
  defaultPriority: z.number().int().min(1).max(4).default(2),
  estimationRequired: z.boolean().default(false),
  estimationField: z.string().default("storyPoints"),
  minEstimate: z.number().nullable().optional(),
  maxEstimate: z.number().nullable().optional(),
  defaultTags: z.array(z.string()).default([]),
  allowedParents: z.array(z.string()).default([]),
  allowedChildren: z.array(z.string()).default([]),
  isActive: z.boolean().default(true),
  isDefault: z.boolean().default(false),
});

export async function GET() {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const templates = await prisma.ticketTemplate.findMany({
    include: {
      azureProject: { select: { id: true, name: true } },
    },
    orderBy: [{ workItemType: "asc" }, { name: "asc" }],
  });

  return NextResponse.json({ templates });
}

export async function POST(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const body = await req.json();
  const parsed = createTemplateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid template payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const created = await prisma.ticketTemplate.create({
    data: {
      name: d.name,
      workItemType: d.workItemType,
      azureProjectId: d.azureProjectId || null,
      description: d.description ?? null,
      titleStructure: d.titleStructure,
      descriptionStructure: d.descriptionStructure,
      acceptanceCriteriaFormat: d.acceptanceCriteriaFormat,
      acceptanceCriteriaBoilerplate: d.acceptanceCriteriaBoilerplate ?? null,
      defaultPriority: d.defaultPriority,
      estimationRequired: d.estimationRequired,
      estimationField: d.estimationField,
      minEstimate: d.minEstimate ?? null,
      maxEstimate: d.maxEstimate ?? null,
      defaultTagsJson: d.defaultTags,
      allowedParentsJson: d.allowedParents,
      allowedChildrenJson: d.allowedChildren,
      version: 1,
      isActive: d.isActive,
      isDefault: d.isDefault,
    },
  });

  await recordAuditLog({
    actorId: authResult.actor.id,
    actorEmail: authResult.actor.email,
    action: "TEMPLATE_CREATED",
    entityType: "TicketTemplate",
    entityId: created.id,
    summary: `Created template "${created.name}" (${created.workItemType}) v1`,
    after: created,
  });

  return NextResponse.json({ template: created }, { status: 201 });
}
