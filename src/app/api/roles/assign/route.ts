import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { effectivePermissions, revokeSessions } from "@/lib/rbac/roles-admin";
import { systemRoleForLegacy } from "@/lib/rbac/catalog";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** RBAC-6: gán role kèm scope site/quầy/làn cho user. */
export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "role.manage");
  if (error) return error;
  const body = await readJson(req);
  const userId = String(body.userId || "");
  const roleId = String(body.roleId || "");
  const siteId = body.siteId ? String(body.siteId) : null;
  const counterId = body.counterId ? String(body.counterId) : null;
  const laneId = body.laneId ? String(body.laneId) : null;
  const [user, role] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.role.findUnique({ where: { id: roleId } }),
  ]);
  if (!user) return fail("Không tìm thấy tài khoản", 404);
  if (!role) return fail("Không tìm thấy role", 404);
  if (siteId && !(await prisma.site.findUnique({ where: { id: siteId } }))) return fail("Địa điểm không tồn tại", 400);
  if (counterId) {
    const counter = await prisma.counter.findUnique({ where: { id: counterId } });
    if (!counter) return fail("Quầy không tồn tại", 400);
    if (siteId && counter.siteId !== siteId) return fail("Quầy không thuộc địa điểm đã chọn", 400);
  }
  if (laneId && !(await prisma.deviceLane.findUnique({ where: { id: laneId } }).catch(() => null))) {
    return fail("Làn không tồn tại", 400);
  }
  const before = await effectivePermissions(userId);
  // User chưa backfill: vật chất hóa role cũ trước, tránh gán role mới làm mất quyền cũ.
  const existing = await prisma.userRole.count({ where: { userId } });
  if (existing === 0) {
    const legacy = systemRoleForLegacy(user.role);
    if (legacy) {
      const legacyRole = await prisma.role.findUnique({ where: { code: legacy.code } });
      if (legacyRole && legacyRole.id !== roleId) {
        await prisma.userRole.create({ data: { userId, roleId: legacyRole.id, siteId: user.siteId } });
      }
    }
  }
  const dup = await prisma.userRole.findFirst({ where: { userId, roleId, siteId, counterId, laneId } });
  const assignment = dup ?? await prisma.userRole.create({ data: { userId, roleId, siteId, counterId, laneId } });
  await revokeSessions([userId]);
  const after = await effectivePermissions(userId);
  await writeAudit({
    actor, action: "role.assign", entity: "UserRole", entityId: assignment.id, ip: clientIp(req),
    detail: { userId, username: user.username, roleCode: role.code, siteId, counterId, laneId, before, after },
  });
  return ok({ ok: true, item: assignment, permissions: after }, dup ? 200 : 201);
}

/** Thu hồi một gán role. Chống tự tước quyền quản trị cuối cùng. */
export async function DELETE(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "role.manage");
  if (error) return error;
  const body = await readJson(req);
  const assignmentId = String(body.assignmentId || "");
  const assignment = await prisma.userRole.findUnique({
    where: { id: assignmentId },
    include: { role: { include: { permissions: true } }, user: true },
  });
  if (!assignment) return fail("Không tìm thấy gán role", 404);
  const count = await prisma.userRole.count({ where: { userId: assignment.userId } });
  if (count <= 1) {
    return fail("Không thu hồi role cuối cùng của tài khoản, gán role khác trước", 409);
  }
  const grantsManage = assignment.role.permissions.some((p) => p.permissionKey === "role.manage");
  if (grantsManage && assignment.user.active) {
    // Sau thu hồi user còn giữ role.manage qua gán khác không? Và còn ai khác giữ không?
    const others = await prisma.userRole.findMany({
      where: { userId: assignment.userId, id: { not: assignmentId } },
      include: { role: { include: { permissions: true } } },
    });
    const stillHolder = others.some((a) => a.role.permissions.some((p) => p.permissionKey === "role.manage"));
    if (!stillHolder) {
      const users = await prisma.user.findMany({ where: { active: true, id: { not: assignment.userId } }, select: { id: true } });
      let otherHolder = false;
      for (const u of users) {
        if ((await effectivePermissions(u.id)).includes("role.manage")) { otherHolder = true; break; }
      }
      if (!otherHolder) return fail("Không thu hồi quyền quản trị phân quyền của người giữ cuối cùng", 403);
    }
  }
  const before = await effectivePermissions(assignment.userId);
  await prisma.userRole.delete({ where: { id: assignmentId } });
  await revokeSessions([assignment.userId]);
  const after = await effectivePermissions(assignment.userId);
  await writeAudit({
    actor, action: "role.revoke", entity: "UserRole", entityId: assignmentId, ip: clientIp(req),
    detail: {
      userId: assignment.userId, username: assignment.user.username, roleCode: assignment.role.code,
      siteId: assignment.siteId, counterId: assignment.counterId, laneId: assignment.laneId, before, after,
    },
  });
  return ok({ ok: true, permissions: after });
}
