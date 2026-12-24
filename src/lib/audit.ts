import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/session";

export async function writeAudit(input: {
  actor?: SessionUser | null;
  action: string;
  entity: string;
  entityId?: string | null;
  detail?: unknown;
  ip?: string | null;
}) {
  await prisma.auditLog.create({
    data: {
      userId: input.actor?.id && input.actor.id !== "token" && !input.actor.id.startsWith("station:") ? input.actor.id : null,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      detailJson: input.detail ? JSON.stringify(input.detail) : null,
      ip: input.ip ?? null,
    },
  });
}

export function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip");
}
