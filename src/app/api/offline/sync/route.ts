import { NextRequest } from "next/server";
import { requireRoles } from "@/lib/api-auth";
import { enqueueOffline, syncOfflineQueue } from "@/domain/offline";
import { ok, readJson } from "@/lib/json";

export async function POST(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech", "operator"]);
  if (error) return error;
  const body = await readJson(req);
  if (body.enqueue) {
    const item = await enqueueOffline(String(body.kind || "validate"), body.payload || body);
    return ok({ ok: true, item });
  }
  const results = await syncOfflineQueue();
  return ok({ ok: true, results });
}
