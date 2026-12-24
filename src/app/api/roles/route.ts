import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { PERMISSIONS } from "@/lib/rbac/catalog";
import { ensurePermissionRows, validPermissions } from "@/lib/rbac/roles-admin";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** RBAC-6: quản trị role/permission — chỉ quản trị (role.manage). */
export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin"], "role.manage");
  if (error) return error;
  const [roles, users, sites, counters, lanes] = await Promise.all([
    prisma.role.findMany({
      include: {
        permissions: true,
        users: {
          include: { user: { select: { id: true, username: true, name: true, active: true } } },
        },
      },
      orderBy: [{ isSystem: "desc" }, { name: "asc" }],
    }),
    prisma.user.findMany({
      select: { id: true, username: true, name: true, role: true, active: true, siteId: true },
      orderBy: { username: "asc" },
    }),
    prisma.site.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.counter.findMany({ select: { id: true, name: true, siteId: true }, orderBy: { name: "asc" } }),
    prisma.deviceLane.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }).catch(() => []),
  ]);
  return ok({
    items: roles.map((r) => ({
      id: r.id, code: r.code, name: r.name, isSystem: r.isSystem,
      permissions: r.permissions.map((p) => p.permissionKey).sort(),
      assignments: r.users.map((a) => ({
        id: a.id, userId: a.userId, username: a.user.username, userName: a.user.name,
        active: a.user.active, siteId: a.siteId, counterId: a.counterId, laneId: a.laneId,
      })),
    })),
    catalog: PERMISSIONS.map(([key, description]) => ({ key, description })),
    users, sites, counters, lanes,
  });
}

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "role.manage");
  if (error) return error;
  const body = await readJson(req);
  const name = String(body.name || "").trim();
  if (!name) return fail("Tên role bắt buộc");
  const permissions = validPermissions(body.permissions ?? []);
  if (!permissions) return fail("Danh sách quyền không hợp lệ", 400);
  const code = String(body.code || "").trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "")
    || `custom_${Date.now().toString(36)}`;
  if (await prisma.role.findUnique({ where: { code } })) return fail(`Mã role đã tồn tại: ${code}`, 409);
  await ensurePermissionRows();
  const role = await prisma.role.create({
    data: { code, name, isSystem: false, permissions: { create: permissions.map((permissionKey) => ({ permissionKey })) } },
  });
  await writeAudit({
    actor, action: "role.create", entity: "Role", entityId: role.id, ip: clientIp(req),
    detail: { before: null, after: { code, name, permissions } },
  });
  return ok({ ok: true, item: { id: role.id, code, name, isSystem: false, permissions } }, 201);
}
