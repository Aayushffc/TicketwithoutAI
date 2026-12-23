import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";

export async function GET() {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const [pendingApprovals, failedSyncs, validationFailures, duplicates] =
    await Promise.all([
      prisma.generationBatch.findMany({
        where: { status: "READY_FOR_REVIEW" },
        select: { id: true, batchCode: true, status: true },
        take: 10,
        orderBy: { createdAt: "desc" },
      }),
      prisma.synchronizationJob.findMany({
        where: { status: { in: ["FAILED", "PARTIAL_FAILURE"] } },
        select: { id: true, status: true, batch: { select: { batchCode: true } } },
        take: 10,
        orderBy: { startedAt: "desc" },
      }),
      prisma.validationResult.count({ where: { errorCount: { gt: 0 } } }),
      prisma.validationResult.count({ where: { duplicateCount: { gt: 0 } } }),
    ]);

  const notifications = [
    ...pendingApprovals.map((b) => ({
      id: `approval-${b.id}`,
      severity: "WARNING" as const,
      title: `Batch ${b.batchCode} awaiting approval`,
      detail: "Ready for review",
      href: "/approvals",
    })),
    ...failedSyncs.map((s) => ({
      id: `sync-${s.id}`,
      severity: "ERROR" as const,
      title: `Sync ${s.status} for ${s.batch.batchCode}`,
      detail: "Retry idempotently from Approvals.",
      href: "/approvals",
    })),
    ...(validationFailures > 0
      ? [
          {
            id: "validation-errors",
            severity: "INFO" as const,
            title: `${validationFailures} ticket(s) with validation errors`,
            detail: `${duplicates} potential duplicate match(es) flagged.`,
            href: "/validation",
          },
        ]
      : []),
  ];

  return NextResponse.json({
    unreadCount: notifications.length,
    notifications,
  });
}
