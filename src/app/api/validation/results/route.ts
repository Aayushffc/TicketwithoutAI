import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";

export async function GET(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const { searchParams } = new URL(req.url);
  const projectId = searchParams.get("projectId");
  const onlyFailures = searchParams.get("onlyFailures") === "true";
  const onlyDuplicates = searchParams.get("onlyDuplicates") === "true";

  const results = await prisma.validationResult.findMany({
    where: {
      ...(projectId ? { azureProjectId: projectId } : {}),
      ...(onlyFailures ? { errorCount: { gt: 0 } } : {}),
      ...(onlyDuplicates ? { duplicateCount: { gt: 0 } } : {}),
    },
    include: {
      azureProject: { select: { id: true, name: true } },
      issues: true,
    },
    orderBy: { evaluatedAt: "desc" },
    take: 150,
  });

  return NextResponse.json({ results });
}
