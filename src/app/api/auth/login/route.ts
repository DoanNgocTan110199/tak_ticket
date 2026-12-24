import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import { attachSession, encodeSession } from "@/lib/session";
import { mfaLoginState, verifyUserTotp } from "@/lib/mfa";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, readJson } from "@/lib/json";
import { rateKey, rateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const limited = rateLimit(rateKey(req, "login"), 20);
  if (!limited.ok) return fail("Quá nhiều lần đăng nhập", 429);
  const body = await readJson(req);
  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  const totp = String(body.totp || "").trim();
  const user = await prisma.user.findUnique({ where: { username } });
  if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
    await writeAudit({
      actor: user ? { ...user, agentId: user.agentId, customerId: user.customerId, siteId: user.siteId } : null,
      action: "login_failed", entity: "User", entityId: user?.id ?? null, ip: clientIp(req),
      detail: { username, reason: !user ? "unknown_user" : !user.active ? "inactive" : "bad_password" },
    }).catch(() => undefined);
    return fail("Sai tài khoản hoặc mật khẩu", 401);
  }
  const state = mfaLoginState(user);
  if (state === "verify") {
    if (!totp) return NextResponse.json({ ok: false, mfaRequired: true, error: "Nhập mã xác thực 6 số" });
    const totpLimited = rateLimit(rateKey(req, `login-totp:${username}`), 10);
    if (!totpLimited.ok) return fail("Quá nhiều lần nhập mã xác thực, thử lại sau ít phút", 429);
    if (!verifyUserTotp(user, totp)) {
      await writeAudit({
        actor: { ...user, agentId: user.agentId, customerId: user.customerId, siteId: user.siteId },
        action: "login_failed", entity: "User", entityId: user.id, ip: clientIp(req),
        detail: { username, reason: "bad_totp" },
      }).catch(() => undefined);
      return fail("Mã xác thực không đúng", 401);
    }
  }
  let token: string;
  try {
    token = await encodeSession({
      mfaState: state === "enroll" ? "enroll" : "ok",
      // RBAC-5: mật khẩu tạm -> phiên hạn chế phải đổi trước; tokenVersion để thu hồi phiên.
      pwdState: user.mustChangePassword ? "change" : "ok",
      tokenVersion: user.tokenVersion,
      id: user.id, username: user.username, name: user.name, role: user.role,
      siteId: user.siteId, agentId: user.agentId, customerId: user.customerId,
    });
  } catch {
    return fail("Máy chủ chưa cấu hình khoá phiên đăng nhập (SESSION_SECRET/STATION_UI_SECRET)", 503);
  }
  const res = NextResponse.json({
    ok: true,
    mfaEnrollRequired: state === "enroll",
    mustChangePassword: user.mustChangePassword,
    user: { id: user.id, username: user.username, name: user.name, role: user.role, siteId: user.siteId },
  });
  attachSession(res, token);
  await writeAudit({
    actor: { ...user, agentId: user.agentId, customerId: user.customerId, siteId: user.siteId },
    action: state === "enroll" ? "login_mfa_enroll_required" : "login",
    entity: "User", entityId: user.id, ip: clientIp(req),
  });
  return res;
}

export const GET = POST;
