import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/session";

/** RBAC-7: che secret/token/mật khẩu khỏi audit detail (đệ quy), cắt detail quá dài. */
const SENSITIVE = /(pass(word)?|secret|token|api[-_]?key|authorization|cookie|credential|private)/i;
export function redactAuditDetail(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[truncated]";
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactAuditDetail(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE.test(k) ? "[redacted]" : redactAuditDetail(v, depth + 1);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 500) return value.slice(0, 500) + "…";
  return value;
}

export async function writeAudit(input: {
  actor?: SessionUser | null;
  action: string;
  entity: string;
  entityId?: string | null;
  detail?: unknown;
  ip?: string | null;
}) {
  const detail = input.detail ? JSON.stringify(redactAuditDetail(input.detail)).slice(0, 8000) : null;
  await prisma.auditLog.create({
    data: {
      userId: input.actor?.id && input.actor.id !== "token" && !input.actor.id.startsWith("station:") ? input.actor.id : null,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      detailJson: detail,
      ip: input.ip ?? null,
    },
  });
}

/** RBAC-7: ghi audit khi bị từ chối quyền (403), không chặn luồng nếu audit lỗi. */
export async function auditAccessDenied(req: Request, actor: SessionUser | null, permission: string, detail?: Record<string, unknown>) {
  await writeAudit({
    actor,
    action: "access_denied",
    entity: "Permission",
    entityId: permission,
    ip: clientIp(req),
    detail: { path: new URL(req.url).pathname, method: req.method, role: actor?.role ?? null, ...detail },
  }).catch(() => undefined);
}

export function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip");
}
