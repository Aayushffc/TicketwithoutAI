import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";

export async function GET() {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const [
      totalRequirements,
      ticketsGenerated,
      pendingApprovals,
      validationAgg,
      validationFailures,
      duplicateSum,
      successfulSyncs,
      failedSyncAgg,
      projects,
    ] = await Promise.all([
      prisma.requirement.count(),
      prisma.proposedWorkItem.count(),
      prisma.generationBatch.count({
        where: { status: "READY_FOR_REVIEW" },
      }),
      prisma.validationResult.aggregate({
        _avg: { qualityScore: true },
      }),
      prisma.validationResult.count({
        where: { errorCount: { gt: 0 } },
      }),
      prisma.validationResult.aggregate({
        _sum: { duplicateCount: true },
      }),
      prisma.azureWorkItemMapping.count(),
      prisma.synchronizationJob.aggregate({
        _sum: { failedItems: true },
      }),
      prisma.azureProject.findMany({
        include: {
          connection: { select: { name: true, mode: true, status: true } },
          _count: {
            select: {
              requirements: true,
              validationResults: true,
              generationBatches: true,
              workItemMappings: true,
            },
          },
          validationResults: {
            select: { qualityScore: true, errorCount: true },
            take: 100,
            orderBy: { evaluatedAt: "desc" },
          },
        },
      }),
    ]);

    const projectStats = projects.map((p) => {
      const scores = p.validationResults.map((v) => v.qualityScore);
      const avgScore =
        scores.length > 0
          ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
          : null;
      return {
        id: p.id,
        name: p.name,
        processTemplate: p.processTemplate ?? "Default",
        connectionName: p.connection.name,
        mode: p.connection.mode,
        requirementsCount: p._count.requirements,
        validationsCount: p._count.validationResults,
        batchesCount: p._count.generationBatches,
        syncedTicketsCount: p._count.workItemMappings,
        avgQualityScore: avgScore,
        validationFailures: p.validationResults.filter((v) => v.errorCount > 0).length,
      };
    });

    return NextResponse.json({
      kpis: {
        totalRequirements,
        ticketsGenerated,
        pendingApprovals,
        validationFailures,
        potentialDuplicates: duplicateSum._sum.duplicateCount ?? 0,
        successfullySyncedTickets: successfulSyncs,
        failedSynchronizations: failedSyncAgg._sum.failedItems ?? 0,
        averageQualityScore: Math.round(validationAgg._avg.qualityScore ?? 0),
      },
      projectStats,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: "Failed to load dashboard metrics.",
        details: err instanceof Error ? err.message : "Database error",
      },
      { status: 500 }
    );
  }
}
