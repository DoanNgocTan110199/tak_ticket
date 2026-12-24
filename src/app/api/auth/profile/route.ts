import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getActor, unauthorized } from "@/lib/api-auth";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";
import {
  MFA_ENROLLABLE_ROLES, confirmMfaEnroll, disableOwnMfa, mfaEnrolled,
  mfaRequiredForRole, startMfaEnroll,
} from "@/lib/mfa";
import { effectivePermissions } from "@/lib/rbac/roles-admin";

/** Hồ sơ tài khoản đang đăng nhập: chỉ dữ liệu của chính mình, không tự nâng quyền. */
async function ownUser(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor || actor.stationId || actor.id === "token") return { actor: null, user: null };
  const user = await prisma.user.findUnique({
    where: { id: actor.id },
    include: {
      site: { select: { id: true, name: true } },
      userRoles: {
        include: {
          role: { select: { id: true, code: true, name: true } },
          site: { select: { id: true, name: true } },
          counter: { select: { id: true, name: true } },
        },
      },
    },
  });
  return { actor, user };
}

export async function GET(req: NextRequest) {
  const { user } = await ownUser(req);
  if (!user) return unauthorized();
  const laneIds = [...new Set(user.userRoles.map((a) => a.laneId).filter(Boolean))] as string[];
  const lanes = laneIds.length
    ? await prisma.deviceLane.findMany({ where: { id: { in: laneIds } }, select: { id: true, name: true } }).catch(() => [])
    : [];
  const laneName = (id: string | null) => (id ? lanes.find((l) => l.id === id)?.name ?? "Làn cổng" : null);
  return ok({
    ok: true,
    profile: {
      id: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
      active: user.active,
      site: user.site,
      mustChangePassword: user.mustChangePassword,
      createdAt: user.createdAt,
      assignments: user.userRoles.map((a) => ({
        id: a.id,
        roleName: a.role.name,
        roleCode: a.role.code,
        siteName: a.site?.name ?? null,
        counterName: a.counter?.name ?? null,
        laneName: laneName(a.laneId),
      })),
      permissions: await effectivePermissions(user.id).catch(() => []),
      mfa: {
        enabled: user.mfaEnabled,
        enrolled: mfaEnrolled(user),
        required: mfaRequiredForRole(user.role),
        enrollable: MFA_ENROLLABLE_ROLES.includes(user.role),
      },
    },
  });
}

/** Sửa họ tên của chính mình. Schema User chưa có email/số điện thoại nên không sửa liên hệ tại đây. */
export async function PATCH(req: NextRequest) {
  const { actor, user } = await ownUser(req);
  if (!actor || !user) return unauthorized();
  const body = await readJson(req);
  if (body.role !== undefined || body.roleId !== undefined || body.siteId !== undefined || body.active !== undefined) {
    return fail("Không tự đổi vai trò, phạm vi hoặc trạng thái tài khoản của chính mình", 403);
  }
  const name = String(body.name || "").trim();
  if (!name) return fail("Họ tên bắt buộc", 400);
  if (name.length > 120) return fail("Họ tên quá dài", 400);
  const before = user.name;
  await prisma.user.update({ where: { id: user.id }, data: { name } });
  await writeAudit({ actor, action: "profile.update_name", entity: "User", entityId: user.id, ip: clientIp(req), detail: { before, after: name } });
  return ok({ ok: true, name });
}

/** Tự bật/tắt xác thực hai lớp theo quy tắc hiện có; vai trò bắt buộc không tự tắt. */
export async function POST(req: NextRequest) {
  const { actor, user } = await ownUser(req);
  if (!actor || !user) return unauthorized();
  const body = await readJson(req);
  const action = String(body.action || "");
  const code = String(body.code || "").trim();

  if (action === "mfa_start") {
    if (mfaEnrolled(user)) return fail("Xác thực hai lớp đã bật", 409);
    const r = await startMfaEnroll(user.id);
    if (!r.ok) return fail(r.error, 400);
    await writeAudit({ actor, action: "profile.mfa_enroll_start", entity: "User", entityId: user.id, ip: clientIp(req) });
    return ok({ ok: true, secret: r.secret, otpauthUri: r.otpauthUri, note: "Khóa cài đặt chỉ hiện một lần" });
  }
  if (action === "mfa_confirm") {
    const r = await confirmMfaEnroll(user.id, code);
    if (!r.ok) return fail(r.error, 400);
    await writeAudit({ actor, action: "profile.mfa_enabled", entity: "User", entityId: user.id, ip: clientIp(req) });
    return ok({ ok: true, note: "Đã bật xác thực hai lớp" });
  }
  if (action === "mfa_disable") {
    const r = await disableOwnMfa(user.id, code);
    if (!r.ok) return fail(r.error, 400);
    await writeAudit({ actor, action: "profile.mfa_disabled", entity: "User", entityId: user.id, ip: clientIp(req) });
    return ok({ ok: true, note: "Đã tắt xác thực hai lớp, các phiên cũ đã bị thu hồi, mời đăng nhập lại" });
  }
  return fail("Thao tác không hợp lệ", 400);
}
