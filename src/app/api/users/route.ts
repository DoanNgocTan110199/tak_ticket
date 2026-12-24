import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { generateTempPassword, hashPassword, passwordPolicyError } from "@/lib/password";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

const ROLES = ["admin", "cashier", "agent", "operator", "tech", "customer"];

/** RBAC-5: vòng đời tài khoản — không mật khẩu mặc định, chống khóa admin cuối. */
export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin"], "user.manage");
  if (error) return error;
  const items = await prisma.user.findMany({
    select: { id: true, username: true, name: true, role: true, siteId: true, agentId: true, active: true, mfaEnabled: true, mustChangePassword: true },
    orderBy: { username: "asc" },
  });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "user.manage");
  if (error) return error;
  const body = await readJson(req);
  const username = String(body.username || "").trim();
  const name = String(body.name || username);
  const role = String(body.role || "cashier");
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
    const revoke = !active || role !== existing.role || !!password;
    const item = await prisma.user.update({
      where: { username },
      data: {
        name, role, active,
        siteId: body.siteId ? String(body.siteId) : null,
        agentId: body.agentId ? String(body.agentId) : null,
        customerId: body.customerId ? String(body.customerId) : null,
        ...(password ? { passwordHash: hashPassword(password), mustChangePassword: true } : {}),
        // RBAC-5: khóa/hạ quyền/reset mật khẩu thu hồi mọi phiên cũ ngay.
        ...(revoke ? { tokenVersion: { increment: 1 } } : {}),
      },
    });
    await writeAudit({ actor, action: "upsert", entity: "User", entityId: item.id, ip: clientIp(req), detail: { username, role, active, passwordReset: !!password, sessionsRevoked: revoke } });
    return ok({ ok: true, item: { id: item.id, username: item.username, name: item.name, role: item.role, active: item.active } });
  }

  // Tạo mới: không mật khẩu mặc định — cấp mật khẩu tạm ngẫu nhiên hiện một lần.
  const tempPassword = password || generateTempPassword();
  const item = await prisma.user.create({
    data: {
      username, name, role, active,
      passwordHash: hashPassword(tempPassword),
      mustChangePassword: true,
      siteId: body.siteId ? String(body.siteId) : null,
      agentId: body.agentId ? String(body.agentId) : null,
      customerId: body.customerId ? String(body.customerId) : null,
    },
  });
  await writeAudit({ actor, action: "create", entity: "User", entityId: item.id, ip: clientIp(req), detail: { username, role, tempPasswordIssued: !password } });
  return ok({
    ok: true,
    item: { id: item.id, username: item.username, name: item.name, role: item.role, active: item.active },
    ...(password ? {} : { tempPassword, note: "Mật khẩu tạm chỉ hiện một lần, người dùng bắt buộc đổi khi đăng nhập" }),
  });
}
