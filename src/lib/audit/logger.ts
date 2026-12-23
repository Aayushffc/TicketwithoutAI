import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

export interface AuditLogInput {
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  before?: unknown;
  after?: unknown;
}

export async function recordAuditLog(input: AuditLogInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        actorEmail: input.actorEmail ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        summary: input.summary,
        beforeJson:
          input.before !== undefined
            ? (JSON.parse(JSON.stringify(input.before)) as Prisma.InputJsonValue)
            : undefined,
        afterJson:
          input.after !== undefined
            ? (JSON.parse(JSON.stringify(input.after)) as Prisma.InputJsonValue)
            : undefined,
      },
    });
  } catch (err) {
    console.error("[AuditLog] Failed to persist audit record:", err);
  }
}
