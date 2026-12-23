import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", database: "connected" });
  } catch (err) {
    return NextResponse.json(
      {
        status: "degraded",
        database: "unreachable",
        message:
          err instanceof Error
            ? err.message
            : "PostgreSQL connection unavailable.",
      },
      { status: 503 }
    );
  }
}
