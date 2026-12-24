import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getActor, forbidden, unauthorized } from "@/lib/api-auth";
import type { SessionUser } from "@/lib/session";
import { writeAudit, clientIp, auditAccessDenied } from "@/lib/audit";
import { rolePermissions, systemRoleForLegacy, type PermissionKey } from "./catalog";
import { STATION_PERMISSIONS } from "@/lib/station";

/**
 * RBAC-1: lớp enforce tập trung.
 * RBAC_MODE=legacy (mặc định): giữ nguyên hành vi requireRoles cũ, không chặn thêm.
 * RBAC_MODE=shadow: tính quyền mới, lệch thì ghi audit rbac_shadow_deny, không chặn.
 * RBAC_MODE=enforce: thiếu permission/scope -> 403.
 * Rollback: đổi RBAC_MODE về legacy, không cần sửa code/dữ liệu.
 */
export type RbacMode = "legacy" | "shadow" | "enforce";

export function rbacMode(): RbacMode {
  const v = process.env.RBAC_MODE?.trim().toLowerCase();
  return v === "shadow" || v === "enforce" ? v : "legacy";
}

export type Assignment = {
  roleCode: string;
  siteId: string | null;
  counterId: string | null;
  laneId: string | null;
  permissions: string[];
};

export type ActorAccess = {
  assignments: Assignment[];
  permissions: string[];
  /** true khi chưa backfill UserRole, quyền suy từ User.role cũ */
  fromLegacyFallback: boolean;
};

/** Quyền hiệu lực của actor: UserRole trong DB, chưa backfill thì suy từ role cũ. */
export async function actorAccess(actor: SessionUser): Promise<ActorAccess> {
  if (actor.stationId) {
    // RBAC-5: trạm chỉ quyền tối thiểu trong phạm vi site/làn của credential.
    return {
      assignments: [{ roleCode: "station", siteId: actor.siteId, counterId: null, laneId: actor.laneId ?? null, permissions: STATION_PERMISSIONS }],
      permissions: STATION_PERMISSIONS,
      fromLegacyFallback: false,
    };
  }
  if (actor.id === "token") {
    // Station token dùng chung: tạm map role tech như hiện tại;
    // credential riêng từng trạm là RBAC-5.
    const tech = systemRoleForLegacy("tech")!;
    const permissions = rolePermissions(tech);
    return {
      assignments: [{ roleCode: "tech", siteId: null, counterId: null, laneId: null, permissions }],
      permissions,
      fromLegacyFallback: true,
    };
  }
  const rows = await prisma.userRole.findMany({
    where: { userId: actor.id },
    include: { role: { include: { permissions: true } } },
  });
  if (rows.length > 0) {
    const assignments = rows.map((r) => ({
      roleCode: r.role.code,
      siteId: r.siteId,
      counterId: r.counterId,
      laneId: r.laneId,
      permissions: r.role.permissions.map((p) => p.permissionKey),
    }));
    return {
      assignments,
      permissions: [...new Set(assignments.flatMap((a) => a.permissions))],
      fromLegacyFallback: false,
    };
  }
  const legacy = systemRoleForLegacy(actor.role);
  if (!legacy) return { assignments: [], permissions: [], fromLegacyFallback: true };
  const permissions = rolePermissions(legacy);
  return {
    assignments: [
      { roleCode: legacy.code, siteId: actor.siteId, counterId: null, laneId: null, permissions },
    ],
    permissions,
    fromLegacyFallback: true,
  };
}

/** Actor có permission (và đúng scope site nếu truyền) hay không. Hàm thuần để test. */
export function hasPermission(
  access: ActorAccess,
  permission: PermissionKey,
  scope?: { siteId?: string | null },
): boolean {
  return access.assignments.some(
    (a) =>
      a.permissions.includes(permission) &&
      (!scope?.siteId || a.siteId === null || a.siteId === scope.siteId),
  );
}

/**
 * Điều kiện lọc dữ liệu theo scope site dùng chung (RBAC-3 sẽ áp vào
 * orders/tickets/reports): gán toàn hệ thống -> {}, có site -> in [...],
 * không gán nào -> rỗng an toàn thay vì xem toàn bộ.
 */
export function scopeWhere(access: ActorAccess): { siteId?: { in: string[] } } {
  if (access.assignments.some((a) => a.siteId === null)) return {};
  const siteIds = [...new Set(access.assignments.map((a) => a.siteId).filter((s): s is string => !!s))];
  return { siteId: { in: siteIds.length ? siteIds : ["__none__"] } };
}

export async function requirePermission(
  req: NextRequest,
  permission: PermissionKey,
  scope?: { siteId?: string | null },
): Promise<{ actor: SessionUser | null; error: NextResponse | null; access: ActorAccess | null }> {
  const actor = await getActor(req);
  if (!actor) return { actor: null, error: unauthorized(), access: null };
  if (actor.mfaState === "enroll") {
    return { actor, error: forbidden("Cần cài đặt MFA trước khi dùng hệ thống"), access: null };
  }
  if (actor.pwdState === "change") {
    return { actor, error: forbidden("Cần đổi mật khẩu tạm trước khi dùng hệ thống"), access: null };
  }
  const mode = rbacMode();
  if (mode === "legacy") return { actor, error: null, access: null };
  const access = await actorAccess(actor);
  const allowed = hasPermission(access, permission, scope);
  if (!allowed && mode === "shadow") {
    console.warn(`[rbac-shadow] ${actor.username} (${actor.role}) thiếu ${permission} — shadow, không chặn`);
    await writeAudit({
      actor,
      action: "rbac_shadow_deny",
      entity: "Permission",
      entityId: permission,
      ip: clientIp(req),
      detail: { legacyRole: actor.role, siteId: scope?.siteId ?? null, fromLegacyFallback: access.fromLegacyFallback },
    }).catch(() => undefined);
    return { actor, error: null, access };
  }
  if (!allowed) {
    await auditAccessDenied(req, actor, permission, { mode });
    return { actor, error: forbidden(`Thiếu quyền ${permission}`), access };
  }
  return { actor, error: null, access };
}

/**
 * RBAC-2: cổng kiểm tra dùng cho API tiền bạc/cấu hình.
 * - legacy: chỉ danh sách role cũ (hành vi trước RBAC, rollback an toàn).
 * - shadow: role cũ vẫn quyết định chặn/cho qua; permission mới chỉ ghi audit
 *   rbac_shadow_deny khi lệch (thiếu quyền mà role cũ cho qua, hoặc có quyền
 *   mà role cũ chặn — role mới như quản lý điểm/kế toán) để rà trước enforce.
 * - enforce: permission mới quyết định; role cũ chỉ còn là fallback suy quyền
 *   khi user chưa backfill UserRole (actorAccess).
 */
export async function requireAccess(
  req: NextRequest,
  legacyRoles: string[],
  permission: PermissionKey,
  scope?: { siteId?: string | null },
): Promise<{ actor: SessionUser | null; error: NextResponse | null; access: ActorAccess | null }> {
  const actor = await getActor(req);
  if (!actor) return { actor: null, error: unauthorized(), access: null };
  if (actor.mfaState === "enroll") {
    return { actor, error: forbidden("Cần cài đặt MFA trước khi dùng hệ thống"), access: null };
  }
  if (actor.pwdState === "change") {
    return { actor, error: forbidden("Cần đổi mật khẩu tạm trước khi dùng hệ thống"), access: null };
  }
  const mode = rbacMode();
  const legacyAllowed = legacyRoles.includes(actor.role);
  if (mode === "legacy") {
    if (!legacyAllowed) await auditAccessDenied(req, actor, permission, { mode, legacyRoles });
    return { actor, error: legacyAllowed ? null : forbidden(), access: null };
  }
  const access = await actorAccess(actor);
  const permissionAllowed = hasPermission(access, permission, scope);
  if (mode === "shadow") {
    if (legacyAllowed !== permissionAllowed) {
      console.warn(
        `[rbac-shadow] ${actor.username} (${actor.role}) ${permission}: role cũ ${legacyAllowed ? "cho qua" : "chặn"}, quyền mới ${permissionAllowed ? "cho qua" : "chặn"} — shadow theo role cũ`,
      );
      await writeAudit({
        actor,
        action: "rbac_shadow_deny",
        entity: "Permission",
        entityId: permission,
        ip: clientIp(req),
        detail: {
          legacyRole: actor.role,
          legacyAllowed,
          permissionAllowed,
          siteId: scope?.siteId ?? null,
          fromLegacyFallback: access.fromLegacyFallback,
        },
      }).catch(() => undefined);
    }
    if (!legacyAllowed) await auditAccessDenied(req, actor, permission, { mode, legacyRoles });
    return { actor, error: legacyAllowed ? null : forbidden(), access };
  }
  // enforce
  if (!permissionAllowed) {
    await auditAccessDenied(req, actor, permission, { mode, siteId: scope?.siteId ?? null });
    return { actor, error: forbidden(`Thiếu quyền ${permission}`), access };
  }
  return { actor, error: null, access };
}

/**
 * RBAC-3: phạm vi site hiệu lực của nhân viên.
 * null = toàn hệ thống (admin/kế toán tổng/gán không site/user cũ chưa gắn site).
 * Khách/đại lý không lọc theo site (phạm vi của họ là đơn/vé của mình).
 */
export function restrictedSiteIds(actor: SessionUser, access: ActorAccess | null): string[] | null {
  if (actor.role === "customer" || actor.role === "agent") return null;
  if (!access || access.assignments.length === 0) return actor.siteId ? [actor.siteId] : null;
  if (access.assignments.some((a) => a.siteId === null)) return null;
  const ids = [...new Set(access.assignments.map((a) => a.siteId).filter((s): s is string => !!s))];
  return ids.length ? ids : null;
}

/**
 * RBAC-3: áp scope site theo RBAC_MODE.
 * legacy: không lọc. shadow: không lọc, ghi audit nếu dữ liệu ngoài scope bị chạm.
 * enforce: trả danh sách site được phép để route lọc/chặn.
 * Trả null = không giới hạn; mảng = chỉ các site này (enforce).
 */
export async function siteScope(
  req: NextRequest,
  actor: SessionUser,
  access: ActorAccess | null,
  entity: string,
): Promise<string[] | null> {
  const mode = rbacMode();
  if (mode === "legacy") return null;
  const ids = restrictedSiteIds(actor, access);
  if (!ids) return null;
  if (mode === "shadow") {
    await writeAudit({
      actor, action: "rbac_shadow_deny", entity, entityId: "site-scope", ip: clientIp(req),
      detail: { legacyRole: actor.role, siteIds: ids, note: "RBAC-3 shadow: enforce sẽ lọc theo site" },
    }).catch(() => undefined);
    return null;
  }
  return ids;
}

/** Kiểm tra một site cụ thể có thuộc scope không, theo RBAC_MODE. */
export async function assertSiteAllowed(
  req: NextRequest,
  actor: SessionUser,
  access: ActorAccess | null,
  siteId: string | null | undefined,
  entity: string,
): Promise<NextResponse | null> {
  const mode = rbacMode();
  if (mode === "legacy" || !siteId) return null;
  const ids = restrictedSiteIds(actor, access);
  if (!ids || ids.includes(siteId)) return null;
  if (mode === "shadow") {
    await writeAudit({
      actor, action: "rbac_shadow_deny", entity, entityId: siteId, ip: clientIp(req),
      detail: { legacyRole: actor.role, siteIds: ids, note: "RBAC-3 shadow: site ngoài phạm vi" },
    }).catch(() => undefined);
    return null;
  }
  await auditAccessDenied(req, actor, "site.scope", { siteId, siteIds: ids });
  return forbidden("Địa điểm ngoài phạm vi phụ trách của tài khoản");
}
