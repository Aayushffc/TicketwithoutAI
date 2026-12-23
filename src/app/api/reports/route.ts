import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";

export async function GET() {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const [
    validationResults,
    issuesByCategory,
    syncJobs,
    approvals,
    projects,
  ] = await Promise.all([
    prisma.validationResult.findMany({
      include: { azureProject: { select: { name: true } }, issues: true },
      orderBy: { evaluatedAt: "desc" },
      take: 250,
    }),
    prisma.validationIssue.groupBy({
      by: ["category", "severity"],
      _count: { id: true },
    }),
    prisma.synchronizationJob.findMany({
      include: { azureProject: { select: { name: true } } },
      orderBy: { startedAt: "desc" },
      take: 50,
    }),
    prisma.approval.findMany({
      include: {
        batch: { select: { batchCode: true, strategy: true } },
        reviewer: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.azureProject.findMany({ select: { id: true, name: true } }),
  ]);

  const projectBreakdown = projects.map((p) => {
    const pResults = validationResults.filter((r) => r.azureProjectId === p.id);
    const avgScore =
      pResults.length > 0
        ? Math.round(
            pResults.reduce((acc, r) => acc + r.qualityScore, 0) / pResults.length
          )
        : 0;
    const missingAc = pResults.filter((r) =>
      r.issues.some((i) => i.category === "ACCEPTANCE_CRITERIA")
    ).length;
    const missingEstimation = pResults.filter((r) =>
      r.issues.some((i) => i.category === "ESTIMATION")
    ).length;
    const duplicates = pResults.filter((r) => r.duplicateCount > 0).length;

    return {
      projectId: p.id,
      projectName: p.name,
      scannedCount: pResults.length,
      avgScore,
      missingAc,
      missingEstimation,
      duplicates,
    };
  });

  const missingAcItems = validationResults.filter((r) =>
    r.issues.some((i) => i.category === "ACCEPTANCE_CRITERIA")
  );
  const missingEstimationItems = validationResults.filter((r) =>
    r.issues.some((i) => i.category === "ESTIMATION")
  );
  const duplicateItems = validationResults.filter((r) => r.duplicateCount > 0);

  return NextResponse.json({
    projectBreakdown,
    issuesByCategory: issuesByCategory.map((g) => ({
      category: g.category,
      severity: g.severity,
      count: g._count.id,
    })),
    missingAcItems,
    missingEstimationItems,
    duplicateItems,
    syncJobs,
    approvals,
  });
}
