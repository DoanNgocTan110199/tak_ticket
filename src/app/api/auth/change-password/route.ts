import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getActor, unauthorized } from "@/lib/api-auth";
import { hashPassword, passwordPolicyError, verifyPassword } from "@/lib/password";
import { attachSession, encodeSession } from "@/lib/session";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, readJson } from "@/lib/json";

/** RBAC-5: đổi mật khẩu (kể cả mật khẩu tạm lần đầu) — thu hồi mọi phiên khác. */
export async function POST(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor || actor.stationId || actor.id === "token") return unauthorized();
  const body = await readJson(req);
  const current = String(body.currentPassword || "");
  const next = String(body.newPassword || "");
  const user = await prisma.user.findUnique({ where: { id: actor.id } });
  if (!user || !verifyPassword(current, user.passwordHash)) return fail("Mật khẩu hiện tại không đúng", 401);
  const err = passwordPolicyError(next, user.username);
  if (err) return fail(err, 400);
  if (next === current) return fail("Mật khẩu mới phải khác mật khẩu hiện tại", 400);
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: hashPassword(next), mustChangePassword: false, tokenVersion: { increment: 1 } },
  });
  const token = await encodeSession({
    mfaState: actor.mfaState, pwdState: "ok", tokenVersion: updated.tokenVersion,
    id: updated.id, username: updated.username, name: updated.name, role: updated.role,
    siteId: updated.siteId, agentId: updated.agentId, customerId: updated.customerId,
  });
  const res = NextResponse.json({ ok: true });
  attachSession(res, token);
  await writeAudit({ actor, action: "change_password", entity: "User", entityId: user.id, ip: clientIp(req) });
  return res;
}
