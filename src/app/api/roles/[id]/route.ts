import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import {
  ensurePermissionRows, revokeSessions, roleSnapshot, validPermissions, wouldLockOutRoleManage,
} from "@/lib/rbac/roles-admin";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

type Ctx = { params: Promise<{ id: string }> };

/** RBAC-6: sửa role. Role hệ thống sửa quyền phải xác nhận cảnh báo (seed db:rbac đồng bộ lại). */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { actor, error } = await requireAccess(req, ["admin"], "role.manage");
  if (error) return error;
  const { id } = await ctx.params;
  const before = await roleSnapshot(id);
  if (!before) return fail("Không tìm thấy role", 404);
  const body = await readJson(req);
  const name = body.name !== undefined ? String(body.name).trim() : before.name;
  if (!name) return fail("Tên role bắt buộc");
  const permissions = body.permissions !== undefined ? validPermissions(body.permissions) : before.permissions;
  if (!permissions) return fail("Danh sách quyền không hợp lệ", 400);
  if (before.isSystem && body.confirmSystem !== true) {
    return fail("Role hệ thống: sửa quyền sẽ bị đồng bộ lại khi chạy db:rbac. Gửi confirmSystem để xác nhận.", 409);
  }
  if (await wouldLockOutRoleManage(id, permissions)) {
    return fail("Không bỏ quyền quản trị phân quyền của người giữ cuối cùng", 403);
  }
  await ensurePermissionRows();
  await prisma.$transaction([
    prisma.role.update({ where: { id }, data: { name } }),
    prisma.rolePermission.deleteMany({ where: { roleId: id } }),
    prisma.rolePermission.createMany({ data: permissions.map((permissionKey) => ({ roleId: id, permissionKey })) }),
  ]);
  // Quyền đổi -> thu hồi phiên user thuộc role để quyền mới áp ngay (RBAC-5).
  await revokeSessions(before.assignments.map((a) => a.userId));
  const after = await roleSnapshot(id);
  await writeAudit({
    actor, action: "role.update", entity: "Role", entityId: id, ip: clientIp(req),
    detail: { before, after },
  });
  return ok({ ok: true, item: after });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { actor, error } = await requireAccess(req, ["admin"], "role.manage");
  if (error) return error;
  const { id } = await ctx.params;
  const before = await roleSnapshot(id);
  if (!before) return fail("Không tìm thấy role", 404);
  if (before.isSystem) return fail("Không xóa role hệ thống", 403);
  if (before.assignments.length > 0) {
    return fail(`Role đang gán cho ${before.assignments.length} tài khoản, thu hồi hết trước khi xóa`, 409);
  }
  await prisma.role.delete({ where: { id } });
  await writeAudit({
    actor, action: "role.delete", entity: "Role", entityId: id, ip: clientIp(req),
    detail: { before, after: null },
  });
  return ok({ ok: true });
}
