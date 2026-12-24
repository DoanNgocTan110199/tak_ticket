import { NextRequest } from "next/server";
import { getActor, unauthorized } from "@/lib/api-auth";
import { actorAccess, rbacMode } from "@/lib/rbac/policy";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor) return unauthorized();
  // RBAC-1: trả permission hiệu lực để UI ẩn/hiện theo quyền thật (RBAC-6);
  // server vẫn là chốt cuối.
  const access = await actorAccess(actor).catch(() => null);
  return ok({
    ok: true,
    user: actor,
    permissions: access?.permissions ?? [],
    rbacMode: rbacMode(),
  });
}
