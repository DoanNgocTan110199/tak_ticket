import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** RBAC-6: quản trị role/permission — route thật DB tạm, test hai chiều. */
const tmp = mkdtempSync(join(tmpdir(), "tak-ticket-rbac6-"));
process.env.DATABASE_URL = `file:${join(tmp, "test.db")}`;
process.env.MISA_MODE = "off";
process.env.RBAC_MODE = "enforce";
const repoRoot = join(import.meta.dirname, "..", "..", "..");

let prisma: typeof import("@/lib/db").prisma;
let encodeSession: typeof import("@/lib/session").encodeSession;
let hashPassword: typeof import("@/lib/password").hashPassword;
let NextRequest: typeof import("next/server").NextRequest;
let rolesGET: typeof import("@/app/api/roles/route").GET;
let rolesPOST: typeof import("@/app/api/roles/route").POST;
let rolePATCH: typeof import("@/app/api/roles/[id]/route").PATCH;
let roleDELETE: typeof import("@/app/api/roles/[id]/route").DELETE;
let assignPOST: typeof import("@/app/api/roles/assign/route").POST;
let assignDELETE: typeof import("@/app/api/roles/assign/route").DELETE;
let userPermGET: typeof import("@/app/api/roles/users/[id]/route").GET;

type U = import("@/lib/session").SessionUser;
const admin: U = { id: "u-ad", username: "ad", name: "Admin", role: "admin", siteId: null, agentId: null, customerId: null, tokenVersion: 0 };
const cashier: U = { id: "u-ca", username: "ca", name: "Thu ngân", role: "cashier", siteId: "site-a", agentId: null, customerId: null, tokenVersion: 0 };

async function reqFor(user: U, url: string, body?: unknown, method?: string) {
  const token = await encodeSession(user);
  return new NextRequest(url, {
    method: method ?? (body ? "POST" : "GET"),
    headers: { cookie: `tak_ticket_session=${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

before(async () => {
  execSync("npx prisma db push --skip-generate", { cwd: repoRoot, env: { ...process.env }, stdio: "pipe" });
  ({ prisma } = await import("@/lib/db"));
  const { syncRbac } = await import("./seed");
  ({ encodeSession } = await import("@/lib/session"));
  ({ hashPassword } = await import("@/lib/password"));
  ({ NextRequest } = await import("next/server"));
  ({ GET: rolesGET, POST: rolesPOST } = await import("@/app/api/roles/route"));
  ({ PATCH: rolePATCH, DELETE: roleDELETE } = await import("@/app/api/roles/[id]/route"));
  ({ POST: assignPOST, DELETE: assignDELETE } = await import("@/app/api/roles/assign/route"));
  ({ GET: userPermGET } = await import("@/app/api/roles/users/[id]/route"));
  await prisma.site.create({ data: { id: "site-a", name: "Điểm A" } });
  await prisma.counter.create({ data: { id: "counter-1", siteId: "site-a", code: "Q1", name: "Quầy 1" } });
  await prisma.user.createMany({
    data: [admin, cashier].map((u) => ({
      id: u.id, username: u.username, passwordHash: hashPassword("Matkhau123"), name: u.name, role: u.role, siteId: u.siteId,
    })),
  });
  await syncRbac(prisma);
});
after(async () => {
  delete process.env.RBAC_MODE;
  await prisma.$disconnect();
  rmSync(tmp, { recursive: true, force: true });
});

test("thiếu quyền quản trị: 403 và DB không đổi", async () => {
  const beforeCount = await prisma.role.count();
  let res = await rolesGET(await reqFor(cashier, "http://localhost/api/roles"));
  assert.equal(res.status, 403);
  res = await rolesPOST(await reqFor(cashier, "http://localhost/api/roles", { name: "Role lậu", permissions: ["role.manage"] }));
  assert.equal(res.status, 403);
  assert.equal(await prisma.role.count(), beforeCount);
});

test("tạo role tùy biến + gán scope: permission hiệu lực đúng, phiên bị thu hồi", async () => {
  let res = await rolesPOST(await reqFor(admin, "http://localhost/api/roles", {
    name: "Báo cáo điểm A", code: "report_site_a", permissions: ["report.view_site", "order.view"],
  }));
  assert.equal(res.status, 201);
  const { item } = await res.json();
  res = await assignPOST(await reqFor(admin, "http://localhost/api/roles/assign", {
    userId: cashier.id, roleId: item.id, siteId: "site-a", counterId: "counter-1",
  }));
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.ok(body.permissions.includes("report.view_site"));
  assert.ok(body.permissions.includes("ticket.sell"), "giữ quyền thu ngân cũ nhờ vật chất hóa role cũ");
  const u = await prisma.user.findUniqueOrThrow({ where: { id: cashier.id } });
  assert.ok(u.tokenVersion > 0, "gán role thu hồi phiên cũ");
  res = await userPermGET(await reqFor(admin, `http://localhost/api/roles/users/${cashier.id}`), ctx(cashier.id));
  assert.equal(res.status, 200);
  const eff = await res.json();
  assert.ok(eff.permissions.includes("report.view_site"));
  assert.ok(eff.assignments.some((a: { siteId: string | null }) => a.siteId === "site-a"));
  // Audit có before/after
  const audit = await prisma.auditLog.findFirst({ where: { action: "role.assign" }, orderBy: { id: "desc" } });
  assert.ok(audit && String(audit.detailJson).includes("before"));
});

test("xóa role hệ thống bị chặn; sửa role hệ thống cần xác nhận cảnh báo", async () => {
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: "admin" } });
  let res = await roleDELETE(await reqFor(admin, `http://localhost/api/roles/${adminRole.id}`, undefined, "DELETE"), ctx(adminRole.id));
  assert.equal(res.status, 403);
  res = await rolePATCH(await reqFor(admin, `http://localhost/api/roles/${adminRole.id}`, { permissions: ["ticket.view"] }, "PATCH"), ctx(adminRole.id));
  assert.equal(res.status, 409, "chưa xác nhận cảnh báo role hệ thống");
});

test("tự tước quyền quản trị cuối cùng bị chặn cả sửa role lẫn thu hồi gán", async () => {
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: "admin" } });
  // Bỏ role.manage khỏi role admin (người giữ duy nhất) -> 403, quyền nguyên trạng
  let res = await rolePATCH(await reqFor(admin, `http://localhost/api/roles/${adminRole.id}`,
    { permissions: ["ticket.view"], confirmSystem: true }, "PATCH"), ctx(adminRole.id));
  assert.equal(res.status, 403);
  const perms = await prisma.rolePermission.findMany({ where: { roleId: adminRole.id } });
  assert.ok(perms.some((p) => p.permissionKey === "role.manage"));
  // Thu hồi gán admin của chính admin duy nhất -> chặn
  const assignment = await prisma.userRole.findFirstOrThrow({ where: { userId: admin.id, roleId: adminRole.id } });
  // Gán thêm role phụ để qua cửa "role cuối cùng", vẫn phải chặn vì là người giữ role.manage cuối
  const cashierRole = await prisma.role.findUniqueOrThrow({ where: { code: "cashier" } });
  await prisma.userRole.create({ data: { userId: admin.id, roleId: cashierRole.id } });
  res = await assignDELETE(await reqFor(admin, "http://localhost/api/roles/assign", { assignmentId: assignment.id }, "DELETE"));
  assert.equal(res.status, 403);
  assert.ok(await prisma.userRole.findUnique({ where: { id: assignment.id } }));
});

test("quyền không hợp lệ bị chặn; xóa role tùy biến đang gán bị chặn, thu hồi xong xóa được", async () => {
  let res = await rolesPOST(await reqFor(admin, "http://localhost/api/roles", { name: "X", permissions: ["quyen.lau"] }));
  assert.equal(res.status, 400);
  const custom = await prisma.role.findUniqueOrThrow({ where: { code: "report_site_a" } });
  res = await roleDELETE(await reqFor(admin, `http://localhost/api/roles/${custom.id}`, undefined, "DELETE"), ctx(custom.id));
  assert.equal(res.status, 409, "đang gán cho tài khoản");
  const assignment = await prisma.userRole.findFirstOrThrow({ where: { roleId: custom.id } });
  res = await assignDELETE(await reqFor(admin, "http://localhost/api/roles/assign", { assignmentId: assignment.id }, "DELETE"));
  assert.equal(res.status, 200);
  res = await roleDELETE(await reqFor(admin, `http://localhost/api/roles/${custom.id}`, undefined, "DELETE"), ctx(custom.id));
  assert.equal(res.status, 200);
  assert.equal(await prisma.role.findUnique({ where: { id: custom.id } }), null);
});
