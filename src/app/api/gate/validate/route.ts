import { NextRequest } from "next/server";
import { forbidden, getActor, hasRole, unauthorized } from "@/lib/api-auth";
import { processCredential } from "@/domain/gate-access";
import { fail, ok, readJson } from "@/lib/json";
import { rateKey, rateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const limited = rateLimit(rateKey(req, "gate"));
  if (!limited.ok) return fail("Quá tải soát vé", 429);
  const actor = await getActor(req);
  if (!actor) return unauthorized();
  if (actor.mfaState === "enroll") return forbidden("Cần cài đặt xác thực hai lớp trước");
  if (!hasRole(actor, ["admin", "operator", "tech"])) return forbidden();
  const body = await readJson(req);
  const ticketCode = String(body.ticketCode || body.qr || "").trim();
  const laneId = String(body.laneId || "").trim();
  if (!ticketCode || !laneId) return fail("ticketCode và laneId bắt buộc");
  const result = await processCredential({
    ticketCode,
    laneId,
    deviceId: body.deviceId ? String(body.deviceId) : null,
    open: body.open !== false,
  });
  return ok(result);
}
