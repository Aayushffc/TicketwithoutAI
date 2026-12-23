import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { recordAuditLog } from "@/lib/audit/logger";
import type { Prisma } from "@prisma/client";

const createRequirementSchema = z.object({
  title: z.string().min(3).max(200),
  description: z.string().min(10),
  azureProjectId: z.string().min(1),
  requirementType: z.string().min(1),
  businessObjective: z.string().min(5),
  expectedBehaviour: z.string().min(5),
  scope: z.string().min(5),
  outOfScope: z.string().optional().nullable(),
  priority: z.number().int().min(1).max(4).default(2),
  targetRelease: z.string().optional().nullable(),
  additionalNotes: z.string().optional().nullable(),
  structuredDataJson: z.record(z.string(), z.unknown()).optional(),
});

export async function GET(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const { searchParams } = new URL(req.url);
  const projectId = searchParams.get("projectId");
  const search = searchParams.get("search")?.trim();

  const requirements = await prisma.requirement.findMany({
    where: {
      ...(projectId ? { azureProjectId: projectId } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" } },
              { code: { contains: search, mode: "insensitive" } },
              { description: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: {
      azureProject: {
        select: {
          id: true,
          name: true,
          connection: { select: { mode: true } },
        },
      },
      createdBy: { select: { id: true, name: true, email: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  return NextResponse.json({ requirements });
}

export async function POST(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const body = await req.json();
  const parsed = createRequirementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid requirement data", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const last = await prisma.requirement.findFirst({
    orderBy: { createdAt: "desc" },
    select: { code: true },
  });
  const lastNum = last?.code?.match(/\d+$/) ? Number(last.code.match(/\d+$/)![0]) : 0;
  const code = `REQ-${String(lastNum + 1).padStart(4, "0")}`;

  const created = await prisma.requirement.create({
    data: {
      code,
      title: d.title,
      description: d.description,
      azureProjectId: d.azureProjectId,
      requirementType: d.requirementType,
      businessObjective: d.businessObjective,
      expectedBehaviour: d.expectedBehaviour,
      scope: d.scope,
      outOfScope: d.outOfScope ?? null,
      priority: d.priority,
      targetRelease: d.targetRelease ?? null,
      additionalNotes: d.additionalNotes ?? null,
      structuredDataJson: d.structuredDataJson
        ? (d.structuredDataJson as Prisma.InputJsonValue)
        : undefined,
      status: "SUBMITTED",
      version: 1,
      createdById: authResult.actor.id,
    },
    include: {
      azureProject: { select: { id: true, name: true } },
    },
  });

  await recordAuditLog({
    actorId: authResult.actor.id,
    actorEmail: authResult.actor.email,
    action: "REQUIREMENT_CREATED",
    entityType: "Requirement",
    entityId: created.id,
    summary: `Created requirement ${created.code}: ${created.title}`,
    after: { code: created.code, title: created.title },
  });

  return NextResponse.json({ requirement: created }, { status: 201 });
}
