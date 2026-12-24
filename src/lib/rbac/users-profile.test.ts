import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Màn hình Quản lý người dùng + Hồ sơ: API bổ sung, route thật DB tạm. */
const tmp = mkdtempSync(join(tmpdir(), "tak-ticket-users-"));
process.env.DATABASE_URL = `file:${join(tmp, "test.db")}`;
process.env.MISA_MODE = "off";
const repoRoot = join(import.meta.dirname, "..", "..", "..");

let prisma: typeof import("@/lib/db").prisma;
let encodeSession: typeof import("@/lib/session").encodeSession;
let hashPassword: typeof import("@/lib/password").hashPassword;
let totpCode: typeof import("@/lib/totp").totpCode;
let NextRequest: typeof import("next/server").NextRequest;
let usersGET: typeof import("@/app/api/users/route").GET;
let usersPOST: typeof import("@/app/api/users/route").POST;
let profileGET: typeof import("@/app/api/auth/profile/route").GET;
let profilePATCH: typeof import("@/app/api/auth/profile/route").PATCH;
let profilePOST: typeof import("@/app/api/auth/profile/route").POST;

type U = import("@/lib/session").SessionUser;
const admin: U = { id: "u-ad", username: "ad", name: "Admin", role: "admin", siteId: null, agentId: null, customerId: null, tokenVersion: 0 };
const cashier: U = { id: "u-ca", username: "ca", name: "Thu ngân", role: "cashier", siteId: "site-a", agentId: null, customerId: null, tokenVersion: 0 };

async function reqFor(user: U | null, url: string, method = "GET", body?: unknown) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (user) {
    const fresh = await prisma.user.findUnique({ where: { id: user.id }, select: { tokenVersion: true } });
    headers.cookie = `tak_ticket_session=${await encodeSession({ ...user, tokenVersion: fresh?.tokenVersion ?? 0 })}`;
  }
  return new NextRequest(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
}

before(async () => {
  execSync("npx prisma db push --skip-generate", { cwd: repoRoot, env: { ...process.env }, stdio: "pipe" });
  ({ prisma } = await import("@/lib/db"));
  const { syncRbac } = await import("./seed");
  ({ encodeSession } = await import("@/lib/session"));
  ({ hashPassword } = await import("@/lib/password"));
  ({ totpCode } = await import("@/lib/totp"));
  ({ NextRequest } = await import("next/server"));
  ({ GET: usersGET, POST: usersPOST } = await import("@/app/api/users/route"));
  ({ GET: profileGET, PATCH: profilePATCH, POST: profilePOST } = await import("@/app/api/auth/profile/route"));
  await prisma.site.create({ data: { id: "site-a", name: "Điểm A" } });
  await prisma.counter.create({ data: { id: "counter-a", siteId: "site-a", code: "Q1", name: "Quầy 1" } });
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

test("danh sách người dùng kèm gán role/phạm vi; thiếu quyền 403 và không lộ hash", async () => {
  process.env.RBAC_MODE = "enforce";
  let res = await usersGET(await reqFor(cashier, "http://localhost/api/users"));
  assert.equal(res.status, 403);
  res = await usersGET(await reqFor(null, "http://localhost/api/users"));
  assert.equal(res.status, 401);
  res = await usersGET(await reqFor(admin, "http://localhost/api/users"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.items.length >= 2 && body.roles.length >= 8 && body.sites.length === 1);
  assert.ok(!JSON.stringify(body).includes("passwordHash"));
  const ca = body.items.find((u: { username: string }) => u.username === "ca");
  assert.ok(ca.assignments.some((a: { roleCode: string }) => a.roleCode === "cashier"));
});

test("tạo nhân viên chọn vai trò + phạm vi quầy; mật khẩu tạm một lần, gán đúng scope", async () => {
  const manager = await prisma.role.findUniqueOrThrow({ where: { code: "site_manager" } });
  const res = await usersPOST(await reqFor(admin, "http://localhost/api/users", "POST", {
    username: "ql1", name: "Quản lý 1", roleId: manager.id, siteId: "site-a", counterId: "counter-a", active: true,
  }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.tempPassword);
  const user = await prisma.user.findUniqueOrThrow({ where: { username: "ql1" }, include: { userRoles: true } });
  assert.equal(user.mustChangePassword, true);
  assert.equal(user.userRoles.length, 1);
  assert.equal(user.userRoles[0].counterId, "counter-a");
  // Phạm vi sai: quầy không thuộc địa điểm khác bị chặn, DB không đổi.
  await prisma.site.create({ data: { id: "site-b", name: "Điểm B" } });
  const bad = await usersPOST(await reqFor(admin, "http://localhost/api/users", "POST", {
    username: "ql2", name: "Quản lý 2", roleId: manager.id, siteId: "site-b", counterId: "counter-a",
  }));
  assert.equal(bad.status, 400);
  assert.equal(await prisma.user.findUnique({ where: { username: "ql2" } }), null);
});

test("reset mật khẩu/MFA: hiện một lần, thu hồi phiên, tự reset bị chặn", async () => {
  let res = await usersPOST(await reqFor(admin, "http://localhost/api/users", "POST", { action: "reset_password", username: "ca" }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.tempPassword);
  const ca = await prisma.user.findUniqueOrThrow({ where: { username: "ca" } });
  assert.equal(ca.mustChangePassword, true);
  assert.ok(ca.tokenVersion > 0);
  res = await usersPOST(await reqFor(admin, "http://localhost/api/users", "POST", { action: "reset_password", username: "ad" }));
  assert.equal(res.status, 403);
  res = await usersPOST(await reqFor(admin, "http://localhost/api/users", "POST", { action: "reset_mfa", username: "ca" }));
  assert.equal(res.status, 200);
  res = await usersPOST(await reqFor(cashier, "http://localhost/api/users", "POST", { action: "reset_password", username: "ad" }));
  assert.equal(res.status, 403);
});

test("hồ sơ: xem của mình, sửa họ tên, không tự nâng quyền", async () => {
  let res = await profileGET(await reqFor(cashier, "http://localhost/api/auth/profile"));
  assert.equal(res.status, 200);
  let body = await res.json();
  assert.equal(body.profile.username, "ca");
  assert.ok(body.profile.assignments.length >= 1);
  assert.equal(body.profile.mfa.required, false);
  res = await profilePATCH(await reqFor(cashier, "http://localhost/api/auth/profile", "PATCH", { name: "Thu ngân A" }));
  assert.equal(res.status, 200);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: "u-ca" } })).name, "Thu ngân A");
  res = await profilePATCH(await reqFor(cashier, "http://localhost/api/auth/profile", "PATCH", { name: "X", role: "admin" }));
  assert.equal(res.status, 403);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: "u-ca" } })).role, "cashier");
  res = await profileGET(await reqFor(null, "http://localhost/api/auth/profile"));
  assert.equal(res.status, 401);
  body = await res.json();
  assert.equal(body.ok, false);
});

test("hồ sơ MFA: thu ngân tự bật/tắt bằng mã đúng; admin bắt buộc không tự tắt", async () => {
  let res = await profilePOST(await reqFor(cashier, "http://localhost/api/auth/profile", "POST", { action: "mfa_start" }));
  assert.equal(res.status, 200);
  const started = await res.json();
  assert.ok(started.secret && started.otpauthUri);
  res = await profilePOST(await reqFor(cashier, "http://localhost/api/auth/profile", "POST", { action: "mfa_confirm", code: "000000" }));
  assert.equal(res.status, 400);
  res = await profilePOST(await reqFor(cashier, "http://localhost/api/auth/profile", "POST", { action: "mfa_confirm", code: totpCode(started.secret) }));
  assert.equal(res.status, 200);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: "u-ca" } })).mfaEnabled, true);
  res = await profilePOST(await reqFor(cashier, "http://localhost/api/auth/profile", "POST", { action: "mfa_disable", code: totpCode(started.secret) }));
  assert.equal(res.status, 200);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: "u-ca" } })).mfaEnabled, false);
  // Admin: bật được nhưng không tự tắt.
  res = await profilePOST(await reqFor(admin, "http://localhost/api/auth/profile", "POST", { action: "mfa_start" }));
  const adStarted = await res.json();
  res = await profilePOST(await reqFor(admin, "http://localhost/api/auth/profile", "POST", { action: "mfa_confirm", code: totpCode(adStarted.secret) }));
  assert.equal(res.status, 200);
  res = await profilePOST(await reqFor(admin, "http://localhost/api/auth/profile", "POST", { action: "mfa_disable", code: totpCode(adStarted.secret) }));
  assert.equal(res.status, 400);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: "u-ad" } })).mfaEnabled, true);
});
