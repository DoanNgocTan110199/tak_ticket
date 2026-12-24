import { NextRequest } from "next/server";
import { requireRoles } from "@/lib/api-auth";
import { handleManualBarrier } from "@/domain/gate-access";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function POST(req: NextRequest) {
  const { actor, error } = await requireRoles(req, ["admin", "operator", "tech"]);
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
