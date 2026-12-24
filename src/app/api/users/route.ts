import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { generateTempPassword, hashPassword, passwordPolicyError } from "@/lib/password";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";
import { resetUserMfa } from "@/lib/mfa";
import { SYSTEM_ROLES } from "@/lib/rbac/catalog";
import { effectivePermissions } from "@/lib/rbac/roles-admin";

const ROLES = ["admin", "cashier", "agent", "operator", "tech", "customer"];

/** Role cũ tương ứng khi tạo/gán bằng role RBAC; role không có legacy dùng quyền thấp nhất. */
function legacyForRoleCode(code: string): string {
  return SYSTEM_ROLES.find((r) => r.code === code)?.legacyRole ?? "customer";
}

async function validateScope(siteId: string | null, counterId: string | null, laneId: string | null) {
  if (siteId && !(await prisma.site.findUnique({ where: { id: siteId } }))) return "Địa điểm không tồn tại";
  if (counterId) {
    const counter = await prisma.counter.findUnique({ where: { id: counterId } });
    if (!counter) return "Quầy không tồn tại";
    if (siteId && counter.siteId !== siteId) return "Quầy không thuộc địa điểm đã chọn";
  }
  if (laneId && !(await prisma.deviceLane.findUnique({ where: { id: laneId } }).catch(() => null))) return "Làn không tồn tại";
  return null;
}

/** RBAC-5 + màn hình Quản lý người dùng: danh sách kèm gán role/phạm vi, không lộ hash. */
export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin"], "user.manage");
  if (error) return error;
  const [users, roles, sites, counters, lanes] = await Promise.all([
    prisma.user.findMany({
      select: {
        id: true, username: true, name: true, role: true, siteId: true, agentId: true,
        active: true, mfaEnabled: true, mustChangePassword: true, createdAt: true,
        userRoles: {
          select: {
            id: true, siteId: true, counterId: true, laneId: true,
            role: { select: { id: true, code: true, name: true, isSystem: true } },
          },
        },
      },
      orderBy: { username: "asc" },
    }),
    prisma.role.findMany({ select: { id: true, code: true, name: true, isSystem: true }, orderBy: [{ isSystem: "desc" }, { name: "asc" }] }),
    prisma.site.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.counter.findMany({ select: { id: true, name: true, siteId: true }, orderBy: { name: "asc" } }),
    prisma.deviceLane.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }).catch(() => []),
  ]);
  return ok({
    items: users.map((u) => ({
      ...u,
      assignments: u.userRoles.map((a) => ({
        id: a.id, roleId: a.role.id, roleCode: a.role.code, roleName: a.role.name,
        siteId: a.siteId, counterId: a.counterId, laneId: a.laneId,
      })),
      userRoles: undefined,
    })),
    roles, sites, counters, lanes,
  });
}

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "user.manage");
  if (error) return error;
  const body = await readJson(req);
  const action = String(body.action || "");
  const username = String(body.username || "").trim();

  // Thao tác nhạy cảm trên tài khoản có sẵn: reset mật khẩu / reset MFA.
  if (action === "reset_password" || action === "reset_mfa") {
    if (!username) return fail("username bắt buộc");
    const target = await prisma.user.findUnique({ where: { username } });
    if (!target) return fail("Không tìm thấy tài khoản", 404);
    if (actor && target.id === actor.id) {
      return fail(action === "reset_password"
        ? "Không tự đặt lại mật khẩu của chính mình tại đây, dùng màn hình Hồ sơ để đổi mật khẩu"
        : "Không tự đặt lại xác thực hai lớp của chính mình, nhờ quản trị viên khác hỗ trợ", 403);
    }
    if (action === "reset_mfa") {
      const r = await resetUserMfa(target.id);
      if (!r.ok) return fail(r.error, 400);
      await writeAudit({ actor, action: "user.reset_mfa", entity: "User", entityId: target.id, ip: clientIp(req), detail: { username } });
      return ok({ ok: true, note: "Đã đặt lại xác thực hai lớp, người dùng đăng nhập lại và cài đặt lại nếu vai trò bắt buộc" });
    }
    const tempPassword = generateTempPassword();
    await prisma.user.update({
      where: { id: target.id },
      data: { passwordHash: hashPassword(tempPassword), mustChangePassword: true, tokenVersion: { increment: 1 } },
    });
    await writeAudit({ actor, action: "user.reset_password", entity: "User", entityId: target.id, ip: clientIp(req), detail: { username, sessionsRevoked: true } });
    return ok({ ok: true, tempPassword, note: "Mật khẩu tạm chỉ hiện một lần, người dùng bắt buộc đổi khi đăng nhập" });
  }

  const name = String(body.name || username);
  // Chọn vai trò theo role RBAC (roleId) hoặc role cũ (tương thích ngược).
  const roleId = body.roleId ? String(body.roleId) : null;
  const scopeSiteId = body.siteId ? String(body.siteId) : null;
  const counterId = body.counterId ? String(body.counterId) : null;
  const laneId = body.laneId ? String(body.laneId) : null;
  let role = String(body.role || "cashier");
  let rbacRole: { id: string; code: string; name: string } | null = null;
  if (roleId) {
    rbacRole = await prisma.role.findUnique({ where: { id: roleId }, select: { id: true, code: true, name: true } });
    if (!rbacRole) return fail("Vai trò không tồn tại, chạy npm run db:rbac để đồng bộ role hệ thống", 400);
    role = legacyForRoleCode(rbacRole.code);
    const scopeErr = await validateScope(scopeSiteId, counterId, laneId);
    if (scopeErr) return fail(scopeErr, 400);
  }
  if (!username) return fail("username bắt buộc");
  if (!ROLES.includes(role)) return fail(`Vai trò không hợp lệ: ${role}`, 400);
  const password = String(body.password || "");
  if (password) {
    const err = passwordPolicyError(password, username);
    if (err) return fail(err, 400);
  }
  const existing = await prisma.user.findUnique({ where: { username } });
  const active = body.active === false ? false : true;

  if (existing) {
    // Chặn tự khóa/hạ quyền chính mình và khóa/hạ quyền admin cuối cùng.
    const losingAdmin = existing.role === "admin" && (role !== "admin" || !active);
    if (actor && existing.id === actor.id && (!active || role !== existing.role)) {
      return fail("Không tự khóa hoặc đổi vai trò của chính mình", 403);
    }
    if (losingAdmin) {
      const admins = await prisma.user.count({ where: { role: "admin", active: true } });
      if (admins <= 1) return fail("Không khóa/hạ quyền quản trị viên cuối cùng", 403);
    }
    // Đổi vai trò RBAC: không tước role.manage của người giữ cuối cùng.
    if (rbacRole && existing.active) {
      const before = await effectivePermissions(existing.id);
      if (before.includes("role.manage")) {
        const newRole = await prisma.role.findUnique({ where: { id: rbacRole.id }, include: { permissions: true } });
        const keeps = newRole?.permissions.some((p) => p.permissionKey === "role.manage");
        if (!keeps) {
          const others = await prisma.user.findMany({ where: { active: true, id: { not: existing.id } }, select: { id: true } });
          let otherHolder = false;
          for (const u of others) {
            if ((await effectivePermissions(u.id)).includes("role.manage")) { otherHolder = true; break; }
          }
          if (!otherHolder) return fail("Không đổi vai trò làm mất người giữ quyền quản trị phân quyền cuối cùng", 403);
        }
      }
    }
    const revoke = !active || role !== existing.role || !!password || !!rbacRole;
    const item = await prisma.user.update({
      where: { username },
      data: {
        name, role, active,
        siteId: scopeSiteId,
        agentId: body.agentId ? String(body.agentId) : null,
        customerId: body.customerId ? String(body.customerId) : null,
        ...(password ? { passwordHash: hashPassword(password), mustChangePassword: true } : {}),
        // RBAC-5: khóa/hạ quyền/reset mật khẩu thu hồi mọi phiên cũ ngay.
        ...(revoke ? { tokenVersion: { increment: 1 } } : {}),
      },
    });
    if (rbacRole) {
      // Đổi vai trò/phạm vi từ màn hình Người dùng: một gán chính thay toàn bộ gán cũ.
      await prisma.userRole.deleteMany({ where: { userId: item.id } });
      await prisma.userRole.create({ data: { userId: item.id, roleId: rbacRole.id, siteId: scopeSiteId, counterId, laneId } });
    }
    await writeAudit({ actor, action: "upsert", entity: "User", entityId: item.id, ip: clientIp(req), detail: { username, role, roleCode: rbacRole?.code ?? null, siteId: scopeSiteId, counterId, laneId, active, passwordReset: !!password, sessionsRevoked: revoke } });
    return ok({ ok: true, item: { id: item.id, username: item.username, name: item.name, role: item.role, active: item.active } });
  }

  // Tạo mới: không mật khẩu mặc định — cấp mật khẩu tạm ngẫu nhiên hiện một lần.
  const tempPassword = password || generateTempPassword();
  const item = await prisma.user.create({
    data: {
      username, name, role, active,
      passwordHash: hashPassword(tempPassword),
      mustChangePassword: true,
      siteId: scopeSiteId,
      agentId: body.agentId ? String(body.agentId) : null,
      customerId: body.customerId ? String(body.customerId) : null,
    },
  });
  if (rbacRole) {
    await prisma.userRole.create({ data: { userId: item.id, roleId: rbacRole.id, siteId: scopeSiteId, counterId, laneId } });
  }
  await writeAudit({ actor, action: "create", entity: "User", entityId: item.id, ip: clientIp(req), detail: { username, role, roleCode: rbacRole?.code ?? null, siteId: scopeSiteId, counterId, laneId, tempPasswordIssued: !password } });
  return ok({
    ok: true,
    item: { id: item.id, username: item.username, name: item.name, role: item.role, active: item.active },
    ...(password ? {} : { tempPassword, note: "Mật khẩu tạm chỉ hiện một lần, người dùng bắt buộc đổi khi đăng nhập" }),
  });
}
