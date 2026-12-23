import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { recordAuditLog } from "@/lib/audit/logger";
import type { Prisma } from "@prisma/client";

const approvalDecisionSchema = z.object({
  batchId: z.string().min(1),
  decision: z.enum(["APPROVED", "REJECTED"]),
  comments: z.string().optional(),
});

export async function GET() {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const approvals = await prisma.approval.findMany({
    include: {
      batch: {
        include: {
          requirement: { select: { code: true, title: true } },
          azureProject: { select: { name: true } },
        },
      },
      reviewer: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return NextResponse.json({ approvals });
}

export async function POST(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const body = await req.json();
  const parsed = approvalDecisionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid approval decision", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const batch = await prisma.generationBatch.findUnique({
    where: { id: d.batchId },
    include: {
      proposedItems: { orderBy: { orderIndex: "asc" } },
      relationships: true,
    },
  });

  if (!batch) {
    return NextResponse.json({ error: "Generation batch not found." }, { status: 404 });
  }

  const snapshotPayload = {
    batchCode: batch.batchCode,
    strategy: batch.strategy,
    decision: d.decision,
    decidedAt: new Date().toISOString(),
    decidedBy: authResult.actor.email,
    templateVersionsSnapshot: batch.templateVersionsSnapshotJson,
    ruleVersionsSnapshot: batch.ruleVersionsSnapshotJson,
    items: batch.proposedItems,
    relationships: batch.relationships,
  };

  const approval = await prisma.$transaction(async (tx) => {
    const rec = await tx.approval.create({
      data: {
        batchId: batch.id,
        decision: d.decision,
        reviewerId: authResult.actor.id,
        comments: d.comments ?? null,
        snapshotJson: JSON.parse(
          JSON.stringify(snapshotPayload)
        ) as Prisma.InputJsonValue,
      },
    });

    await tx.proposedWorkItem.updateMany({
      where: { batchId: batch.id },
      data: { approvalStatus: d.decision === "APPROVED" ? "APPROVED" : "REJECTED" },
    });

    await tx.generationBatch.update({
      where: { id: batch.id },
      data: { status: d.decision === "APPROVED" ? "APPROVED" : "REJECTED" },
    });

    return rec;
  });

  await recordAuditLog({
    actorId: authResult.actor.id,
    actorEmail: authResult.actor.email,
    action: `BATCH_${d.decision}`,
    entityType: "Approval",
    entityId: approval.id,
    summary: `${d.decision} batch ${batch.batchCode} (${batch.proposedItems.length} item(s)).`,
  });

  return NextResponse.json({ approval }, { status: 201 });
}
