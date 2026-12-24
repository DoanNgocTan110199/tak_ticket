import type { PrismaClient } from "@prisma/client";
import { PERMISSIONS, SYSTEM_ROLES, rolePermissions, systemRoleForLegacy } from "./catalog";

export type RbacSyncReport = {
  permissions: number;
  roles: number;
  backfilledUsers: number;
  /** user có User.role không thuộc catalog — không gán role, cần admin xử lý tay */
  unknownLegacyUsers: { id: string; username: string; role: string }[];
};

/**
 * Đồng bộ catalog permission/role hệ thống vào DB + backfill UserRole từ
 * User.role cũ. Idempotent: chạy lại không nhân đôi, không xóa role tùy biến,
 * không đụng mật khẩu/trạng thái user. Quyền của role hệ thống được đồng bộ
 * cứng theo catalog (sửa quyền role hệ thống trên UI sẽ bị ghi đè khi seed lại —
 * quyền tùy biến đi qua role riêng, RBAC-6).
 */
export async function syncRbac(prisma: PrismaClient): Promise<RbacSyncReport> {
  for (const [key, description] of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key },
      create: { key, description },
      update: { description },
    });
  }

  const roleIdByCode = new Map<string, string>();
  for (const role of SYSTEM_ROLES) {
    const row = await prisma.role.upsert({
      where: { code: role.code },
      create: { code: role.code, name: role.name, isSystem: true },
      update: { name: role.name, isSystem: true },
    });
    roleIdByCode.set(role.code, row.id);
    const keys = rolePermissions(role);
    await prisma.rolePermission.deleteMany({ where: { roleId: row.id } });
    await prisma.rolePermission.createMany({
      data: keys.map((permissionKey) => ({ roleId: row.id, permissionKey })),
    });
  }

  const users = await prisma.user.findMany({ select: { id: true, username: true, role: true, siteId: true } });
  const unknownLegacyUsers: RbacSyncReport["unknownLegacyUsers"] = [];
  let backfilledUsers = 0;
  for (const user of users) {
    const systemRole = systemRoleForLegacy(user.role);
    if (!systemRole) {
      unknownLegacyUsers.push({ id: user.id, username: user.username, role: user.role });
      continue;
    }
    const roleId = roleIdByCode.get(systemRole.code)!;
    // ID xác định để upsert idempotent (unique composite với cột scope nullable
    // không dedupe được trên SQLite).
    const id = `ur_${user.id}_${roleId}`;
    await prisma.userRole.upsert({
      where: { id },
      create: { id, userId: user.id, roleId, siteId: user.siteId },
      update: { siteId: user.siteId },
    });
    backfilledUsers += 1;
  }

  // RBAC-3: mỗi địa điểm có sẵn Quầy 1 để mở ca ngay; không ghi đè quầy đã tạo.
  const sites = await prisma.site.findMany({ select: { id: true } });
  for (const site of sites) {
    await prisma.counter.upsert({
      where: { siteId_code: { siteId: site.id, code: "Q1" } },
      create: { siteId: site.id, code: "Q1", name: "Quầy 1" },
      update: {},
    });
  }

  return {
    permissions: PERMISSIONS.length,
    roles: SYSTEM_ROLES.length,
    backfilledUsers,
    unknownLegacyUsers,
  };
}
