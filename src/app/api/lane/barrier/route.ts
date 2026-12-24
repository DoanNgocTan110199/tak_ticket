import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { handleManualBarrier } from "@/domain/gate-access";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "operator", "tech"], "gate.manual_open");
  if (error) return error;
  const body = await readJson(req);
  const laneId = String(body.laneId || "");
  const action = body.action === "close" ? "close" : "open";
  if (!laneId) return fail("laneId bắt buộc");
  if (actor?.stationId && actor.laneId && actor.laneId !== laneId) return fail("Credential trạm không thuộc làn này", 403);
  const result = await handleManualBarrier({ laneId, action });
  await writeAudit({ actor, action: `barrier_${action}`, entity: "Lane", entityId: laneId, ip: clientIp(req) });
  if (!result.ok) return fail(result.error);
  return ok({ ok: true });
}
