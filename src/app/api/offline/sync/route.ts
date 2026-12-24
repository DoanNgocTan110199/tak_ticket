import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { enqueueOffline, syncOfflineQueue } from "@/domain/offline";
import { ok, readJson } from "@/lib/json";
import { writeAudit, clientIp } from "@/lib/audit";

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "tech", "operator"], "offline.sync");
  if (error) return error;
  const body = await readJson(req);
  if (body.enqueue) {
    const item = await enqueueOffline(String(body.kind || "validate"), body.payload || body);
    await writeAudit({ actor, action: "offline_enqueue", entity: "OfflineQueue", entityId: item.id, ip: clientIp(req), detail: { kind: item.kind } }).catch(() => undefined);
    return ok({ ok: true, item });
  }
  const results = await syncOfflineQueue();
  await writeAudit({ actor, action: "offline_sync_run", entity: "OfflineQueue", ip: clientIp(req), detail: { count: Array.isArray(results) ? results.length : null } }).catch(() => undefined);
  return ok({ ok: true, results });
}
