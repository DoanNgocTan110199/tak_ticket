import { NextRequest } from "next/server";
import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { getActor, unauthorized, forbidden } from "@/lib/api-auth";
import { attachSession, encodeSession } from "@/lib/session";
import {
  confirmMfaEnroll,
  disableOwnMfa,
  mfaEnrolled,
  mfaRequiredForRole,
  resetUserMfa,
  startMfaEnroll,
} from "@/lib/mfa";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";
import { rateKey, rateLimit } from "@/lib/rate-limit";

/** Trạng thái xác thực hai lớp của chính người dùng (không trả secret). */
export async function GET(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor || actor.id === "token") return unauthorized();
  const user = await prisma.user.findUnique({ where: { id: actor.id } });
  if (!user) return unauthorized();
  return ok({
    ok: true,
    username: user.username,
    role: user.role,
    required: mfaRequiredForRole(user.role),
    enrolled: mfaEnrolled(user),
    enrollPending: !!user.mfaPendingSecretEnc,
  });
}

export async function POST(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor || actor.id === "token") return unauthorized();
  const body = await readJson(req);
  const action = String(body.action || "");

  if (action === "start-enroll") {
    const limited = rateLimit(rateKey(req, `mfa-enroll:${actor.username}`), 10);
    if (!limited.ok) return fail("Thử lại sau ít phút", 429);
    const result = await startMfaEnroll(actor.id);
    if (!result.ok) return fail(result.error, 403);
    const qr = await QRCode.toDataURL(result.otpauthUri, { margin: 1, width: 240 });
    await writeAudit({ actor, action: "mfa_enroll_start", entity: "User", entityId: actor.id, ip: clientIp(req) });
    return ok({ ok: true, secret: result.secret, otpauthUri: result.otpauthUri, qr });
  }

  if (action === "confirm-enroll") {
    const limited = rateLimit(rateKey(req, `mfa-confirm:${actor.username}`), 10);
    if (!limited.ok) return fail("Quá nhiều lần nhập mã xác thực, thử lại sau ít phút", 429);
    const result = await confirmMfaEnroll(actor.id, String(body.code || ""));
    if (!result.ok) return fail(result.error, 401);
    await writeAudit({ actor, action: "mfa_enroll_confirm", entity: "User", entityId: actor.id, ip: clientIp(req) });
    // Nâng phiên hạn chế thành phiên đầy đủ ngay sau khi enroll xong
    const res = ok({ ok: true, enrolled: true });
    try {
      const token = await encodeSession({ ...actor, mfaState: "ok" });
      attachSession(res, token);
    } catch {
      return fail("Máy chủ chưa cấu hình khoá phiên đăng nhập", 503);
    }
    return res;
  }

  if (action === "disable") {
    if (actor.mfaState === "enroll") return forbidden("Cần cài đặt xác thực hai lớp trước");
    const limited = rateLimit(rateKey(req, `mfa-disable:${actor.username}`), 10);
    if (!limited.ok) return fail("Thử lại sau ít phút", 429);
    const result = await disableOwnMfa(actor.id, String(body.code || ""));
    if (!result.ok) return fail(result.error, 403);
    await writeAudit({ actor, action: "mfa_disable", entity: "User", entityId: actor.id, ip: clientIp(req) });
    return ok({ ok: true, enrolled: false });
  }

  if (action === "admin-reset") {
    if (actor.role !== "admin" || actor.mfaState === "enroll") return forbidden();
    const userId = String(body.userId || "");
    if (!userId) return fail("Thiếu tài khoản cần đặt lại");
    const result = await resetUserMfa(userId);
    if (!result.ok) return fail(result.error, 404);
    await writeAudit({
      actor,
      action: "mfa_admin_reset",
      entity: "User",
      entityId: userId,
      detail: { username: result.username },
      ip: clientIp(req),
    });
    return ok({ ok: true });
  }

  return fail("Thao tác không hợp lệ");
}
