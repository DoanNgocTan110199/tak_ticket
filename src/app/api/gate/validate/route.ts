import { NextRequest } from "next/server";
import { forbidden } from "@/lib/api-auth";
import { processCredential } from "@/domain/gate-access";
import { fail, ok, readJson } from "@/lib/json";
import { rateKey, rateLimit } from "@/lib/rate-limit";
import { actorAccess, assertSiteAllowed, requireAccess } from "@/lib/rbac/policy";
import { writeAudit, clientIp } from "@/lib/audit";
import { prisma } from "@/lib/db";

export async function POST(req: NextRequest) {
  const limited = rateLimit(rateKey(req, "gate"));
  if (!limited.ok) return fail("Quá tải soát vé", 429);
  const { actor, error } = await requireAccess(req, ["admin", "operator", "tech"], "gate.validate");
  if (error || !actor) return error!;
  const body = await readJson(req);
  const ticketCode = String(body.ticketCode || body.qr || "").trim();
  const laneId = String(body.laneId || "").trim();
  if (!ticketCode || !laneId) return fail("ticketCode và laneId bắt buộc");
  // RBAC-5: credential trạm gắn làn/site nào chỉ soát làn/site đó.
  if (actor.stationId) {
    if (actor.laneId && actor.laneId !== laneId) return forbidden("Credential trạm không thuộc làn này");
    if (actor.siteId) {
      const lane = await prisma.deviceLane.findUnique({ where: { id: laneId }, include: { gate: { select: { siteId: true } } } });
      if (lane?.gate?.siteId && lane.gate.siteId !== actor.siteId) return forbidden("Credential trạm không thuộc địa điểm này");
    }
  }
  // RBAC-3: soát cổng chỉ thao tác làn thuộc site mình (enforce).
  if (actor.id !== "token" && !actor.stationId) {
    const lane = await prisma.deviceLane.findUnique({ where: { id: laneId }, include: { gate: { select: { siteId: true } } } });
    const scopeError = await assertSiteAllowed(req, actor, await actorAccess(actor), lane?.gate?.siteId, "DeviceLane");
    if (scopeError) return scopeError;
  }
  const result = await processCredential({
    ticketCode,
    laneId,
    deviceId: body.deviceId ? String(body.deviceId) : null,
    open: body.open !== false,
  });
  await writeAudit({
    actor, action: "gate_validate", entity: "DeviceLane", entityId: laneId, ip: clientIp(req),
    detail: { stationId: actor.stationId ?? null, ok: (result as { ok?: boolean }).ok ?? null, result: (result as { result?: string }).result ?? null },
  }).catch(() => undefined);
  return ok(result);
}
