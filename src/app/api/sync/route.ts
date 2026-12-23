import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/auth-guard";
import { executeBatchSynchronization } from "@/lib/sync/engine";

const syncRequestSchema = z.object({
  batchId: z.string().min(1),
});

export async function GET() {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const [jobs, mappings] = await Promise.all([
    prisma.synchronizationJob.findMany({
      include: {
        batch: { select: { batchCode: true } },
        azureProject: { select: { name: true } },
        triggeredBy: { select: { name: true, email: true } },
      },
      orderBy: { startedAt: "desc" },
      take: 50,
    }),
    prisma.azureWorkItemMapping.findMany({
      include: {
        proposedWorkItem: { select: { tempKey: true, title: true } },
        azureProject: { select: { name: true } },
      },
      orderBy: { lastSyncedAt: "desc" },
      take: 100,
    }),
  ]);

  return NextResponse.json({ jobs, mappings });
}

export async function POST(req: Request) {
  const authResult = await requireApiAuth();
  if (authResult.errorResponse) return authResult.errorResponse;

  const body = await req.json();
  const parsed = syncRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid sync request", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const job = await executeBatchSynchronization({
      batchId: parsed.data.batchId,
      triggeredById: authResult.actor.id,
      triggeredByEmail: authResult.actor.email,
    });
    return NextResponse.json({ job }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Synchronization execution failed.",
      },
      { status: 400 }
    );
  }
}
