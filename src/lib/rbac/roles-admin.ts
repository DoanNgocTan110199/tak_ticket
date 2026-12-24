import { prisma } from "@/lib/db";
import { PERMISSIONS, PERMISSION_KEYS, systemRoleForLegacy } from "./catalog";

/**
 * RBAC-6: logic quản trị role/permission dùng chung cho API.
 * Chống tự khóa quyền: sau mọi thay đổi phải còn ít nhất một tài khoản
 * đang hoạt động giữ quyền role.manage hiệu lực (kể cả fallback role cũ).
 */

export function validPermissions(input: unknown): string[] | null {
  if (!Array.isArray(input)) return null;
  const keys = [...new Set(input.map((x) => String(x)))];
  return keys.every((k) => (PERMISSION_KEYS as string[]).includes(k)) ? keys : null;
}

export async function ensurePermissionRows() {
  for (const [key, description] of PERMISSIONS) {
    await prisma.permission.upsert({ where: { key }, update: { description }, create: { key, description } });
  }
}

/** User có giữ role.manage hiệu lực không (UserRole, chưa gán thì fallback role cũ). */
export async function effectivePermissions(userId: string): Promise<string[]> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!user) return [];
  const rows = await prisma.userRole.findMany({
    where: { userId },
    include: { role: { include: { permissions: true } } },
  });
  if (rows.length > 0) {
    return [...new Set(rows.flatMap((r) => r.role.permissions.map((p) => p.permissionKey)))];
  }
  const legacy = systemRoleForLegacy(user.role);
  if (!legacy) return [];
  return legacy.permissions === "*" ? [...PERMISSION_KEYS] : [...legacy.permissions];
}

/** Số tài khoản active giữ role.manage, tính như thể thay đổi giả định đã áp. */
export async function roleManageHolders(exclude?: { userId: string }): Promise<number> {
  const users = await prisma.user.findMany({ where: { active: true }, select: { id: true } });
  let count = 0;
  for (const u of users) {
    if (exclude && u.id === exclude.userId) continue;
    if ((await effectivePermissions(u.id)).includes("role.manage")) count += 1;
  }
  return count;
}

/**
 * Kiểm tra chống khóa quyền cho một thay đổi sắp áp lên role:
 * nếu role đang cấp role.manage cho ai đó mà bản mới bỏ quyền đó,
 * phải còn người khác giữ role.manage ngoài các user chỉ nhờ role này.
 */
export async function wouldLockOutRoleManage(
  roleId: string,
  nextPermissions: string[] | null, // null = xóa role
): Promise<boolean> {
  const role = await prisma.role.findUnique({
    where: { id: roleId },
    include: { permissions: true, users: { include: { user: { select: { id: true, active: true } } } } },
  });
  if (!role) return false;
  const hadManage = role.permissions.some((p) => p.permissionKey === "role.manage");
  if (!hadManage) return false;
  if (nextPermissions?.includes("role.manage")) return false;
  // User nào mất role.manage nếu role này mất quyền/xóa?
  const affected = [...new Set(role.users.filter((a) => a.user.active).map((a) => a.userId))];
  if (affected.length === 0) return false;
  const all = await prisma.user.findMany({ where: { active: true }, select: { id: true } });
  for (const u of all) {
    if (affected.includes(u.id)) {
      // còn đường khác giữ role.manage ngoài role này không?
      const others = await prisma.userRole.findMany({
        where: { userId: u.id, roleId: { not: roleId } },
        include: { role: { include: { permissions: true } } },
      });
      if (others.some((a) => a.role.permissions.some((p) => p.permissionKey === "role.manage"))) return false;
    } else if ((await effectivePermissions(u.id)).includes("role.manage")) {
      return false;
    }
  }
  return true;
}

/** Thu hồi phiên của các user bị ảnh hưởng bởi thay đổi role (cơ chế RBAC-5). */
export async function revokeSessions(userIds: string[]) {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return;
  await prisma.user.updateMany({ where: { id: { in: ids } }, data: { tokenVersion: { increment: 1 } } });
}

export async function roleSnapshot(roleId: string) {
  const role = await prisma.role.findUnique({
    where: { id: roleId },
    include: { permissions: true, users: { select: { userId: true, siteId: true, counterId: true, laneId: true } } },
  });
  if (!role) return null;
  return {
    id: role.id, code: role.code, name: role.name, isSystem: role.isSystem,
    permissions: role.permissions.map((p) => p.permissionKey).sort(),
    assignments: role.users,
  };
}
