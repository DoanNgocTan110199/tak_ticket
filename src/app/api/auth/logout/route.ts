import { NextRequest, NextResponse } from "next/server";
import { clearSession } from "@/lib/session";
import { getActor } from "@/lib/api-auth";
import { writeAudit, clientIp } from "@/lib/audit";

export async function POST(req: NextRequest) {
  const actor = await getActor(req).catch(() => null);
  if (actor) {
    await writeAudit({ actor, action: "logout", entity: "User", entityId: actor.id.startsWith("station:") ? null : actor.id, ip: clientIp(req) }).catch(() => undefined);
  }
  const res = NextResponse.json({ ok: true });
  clearSession(res);
  return res;
}
