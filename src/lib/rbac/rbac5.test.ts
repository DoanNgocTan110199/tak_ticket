import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** RBAC-5: thu hồi phiên, vòng đời tài khoản, station credential — route thật DB tạm. */
const tmp = mkdtempSync(join(tmpdir(), "tak-ticket-rbac5-"));
process.env.DATABASE_URL = `file:${join(tmp, "test.db")}`;
process.env.MISA_MODE = "off";
const repoRoot = join(import.meta.dirname, "..", "..", "..");

let prisma: typeof import("@/lib/db").prisma;
let encodeSession: typeof import("@/lib/session").encodeSession;
let hashPassword: typeof import("@/lib/password").hashPassword;
let NextRequest: typeof import("next/server").NextRequest;
let usersPOST: typeof import("@/app/api/users/route").POST;
let meGET: typeof import("@/app/api/auth/me/route").GET;
let changePOST: typeof import("@/app/api/auth/change-password/route").POST;
let stationsPOST: typeof import("@/app/api/stations/route").POST;
let stationsPATCH: typeof import("@/app/api/stations/route").PATCH;
let gatePOST: typeof import("@/app/api/gate/validate/route").POST;

type U = import("@/lib/session").SessionUser;
const admin: U = { id: "u-ad", username: "ad", name: "Admin", role: "admin", siteId: null, agentId: null, customerId: null, tokenVersion: 0 };
const cashier: U = { id: "u-ca", username: "ca", name: "Thu ngân", role: "cashier", siteId: "site-a", agentId: null, customerId: null, tokenVersion: 0 };

async function reqFor(user: U, url = "http://localhost/api/test", body?: unknown) {
  const token = await encodeSession(user);
  return new NextRequest(url, {
    method: body ? "POST" : "GET",
    headers: { cookie: `tak_ticket_session=${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}
function stationReq(token: string, laneId: string) {
  return new NextRequest("http://localhost/api/gate/validate", {
    method: "POST",
    headers: { "x-station-token": token, "content-type": "application/json" },
    body: JSON.stringify({ ticketCode: "NOPE", laneId }),
  });
}

before(async () => {
  execSync("npx prisma db push --skip-generate", { cwd: repoRoot, env: { ...process.env }, stdio: "pipe" });
  ({ prisma } = await import("@/lib/db"));
  const { syncRbac } = await import("./seed");
  ({ encodeSession } = await import("@/lib/session"));
  ({ hashPassword } = await import("@/lib/password"));
  ({ NextRequest } = await import("next/server"));
  ({ POST: usersPOST } = await import("@/app/api/users/route"));
  ({ GET: meGET } = await import("@/app/api/auth/me/route"));
  ({ POST: changePOST } = await import("@/app/api/auth/change-password/route"));
  ({ POST: stationsPOST, PATCH: stationsPATCH } = await import("@/app/api/stations/route"));
  ({ POST: gatePOST } = await import("@/app/api/gate/validate/route"));
  await prisma.site.create({ data: { id: "site-a", name: "Điểm A" } });
  await prisma.user.createMany({
    data: [admin, cashier].map((u) => ({
      id: u.id, username: u.username, passwordHash: hashPassword("Matkhau123"), name: u.name, role: u.role, siteId: u.siteId,
    })),
  });
  await syncRbac(prisma);
});
after(async () => {
  delete process.env.RBAC_MODE;
  delete process.env.STATION_LEGACY_TOKEN;
  await prisma.$disconnect();
  rmSync(tmp, { recursive: true, force: true });
});

test("khóa tài khoản: phiên cũ 401 ngay; mở lại phiên cũ vẫn chết (tokenVersion)", async () => {
  process.env.RBAC_MODE = "enforce";
  let res = await meGET(await reqFor(cashier, "http://localhost/api/auth/me"));
  assert.equal(res.status, 200);
  res = await usersPOST(await reqFor(admin, "http://localhost/api/users", { username: "ca", name: "Thu ngân", role: "cashier", siteId: "site-a", active: false }));
  assert.equal(res.status, 200);
  res = await meGET(await reqFor(cashier, "http://localhost/api/auth/me"));
  assert.equal(res.status, 401);
  res = await usersPOST(await reqFor(admin, "http://localhost/api/users", { username: "ca", name: "Thu ngân", role: "cashier", siteId: "site-a", active: true }));
  assert.equal(res.status, 200);
  res = await meGET(await reqFor(cashier, "http://localhost/api/auth/me"));
  assert.equal(res.status, 401, "phiên cũ không sống lại sau mở khóa");
});

test("admin cuối không tự khóa/hạ quyền được; role lạ và mật khẩu yếu bị chặn", async () => {
  let res = await usersPOST(await reqFor(admin, "http://localhost/api/users", { username: "ad", role: "admin", active: false }));
  assert.equal(res.status, 403);
  res = await usersPOST(await reqFor(admin, "http://localhost/api/users", { username: "ad", role: "cashier" }));
  assert.equal(res.status, 403);
  res = await usersPOST(await reqFor(admin, "http://localhost/api/users", { username: "new1", role: "superuser" }));
  assert.equal(res.status, 400);
  res = await usersPOST(await reqFor(admin, "http://localhost/api/users", { username: "new1", role: "cashier", password: "123456" }));
  assert.equal(res.status, 400);
  assert.equal(await prisma.user.findUnique({ where: { username: "new1" } }), null);
});

test("tạo user không mật khẩu: cấp tạm ngẫu nhiên một lần + bắt đổi; đổi xong phiên khác chết", async () => {
  const res = await usersPOST(await reqFor(admin, "http://localhost/api/users", { username: "nv1", name: "Nhân viên 1", role: "cashier", siteId: "site-a" }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.tempPassword && body.tempPassword !== "123456");
  const nv = await prisma.user.findUniqueOrThrow({ where: { username: "nv1" } });
  assert.equal(nv.mustChangePassword, true);
  const nvSession: U = { id: nv.id, username: "nv1", name: nv.name, role: "cashier", siteId: "site-a", agentId: null, customerId: null, tokenVersion: nv.tokenVersion, pwdState: "change" };
  // Phiên hạn chế: gọi API nghiệp vụ bị chặn, đổi mật khẩu được.
  let r2 = await usersPOST(await reqFor(nvSession, "http://localhost/api/users", { username: "x", role: "cashier" }));
  assert.equal(r2.status, 403);
  r2 = await changePOST(await reqFor(nvSession, "http://localhost/api/auth/change-password", { currentPassword: body.tempPassword, newPassword: "MatkhauMoi456" }));
  assert.equal(r2.status, 200);
  const afterChange = await prisma.user.findUniqueOrThrow({ where: { id: nv.id } });
  assert.equal(afterChange.mustChangePassword, false);
  // Cookie cũ (tokenVersion cũ) chết.
  r2 = await meGET(await reqFor(nvSession, "http://localhost/api/auth/me"));
  assert.equal(r2.status, 401);
});

test("station credential: trạm làn A không soát làn B, thu hồi là chết, token cũ tắt được", async () => {
  const res = await stationsPOST(await reqFor(admin, "http://localhost/api/stations", { name: "Trạm cổng A", siteId: "site-a", laneId: "lane-a" }));
  assert.equal(res.status, 200);
  const { token, item } = await res.json();
  assert.ok(token.startsWith("st_"));
  // Làn B: chặn 403 trước khi chạm vé.
  let r = await gatePOST(stationReq(token, "lane-b"));
  assert.equal(r.status, 403);
  // Làn A: qua cổng quyền (vé không tồn tại -> Deny nghiệp vụ, không phải 401/403).
  r = await gatePOST(stationReq(token, "lane-a"));
  assert.equal(r.status, 200);
  // Thu hồi: token chết ngay.
  const patch = new NextRequest("http://localhost/api/stations", {
    method: "PATCH",
    headers: { cookie: `tak_ticket_session=${await encodeSession(admin)}`, "content-type": "application/json" },
    body: JSON.stringify({ id: item.id, action: "revoke" }),
  });
  assert.equal((await stationsPATCH(patch)).status, 200);
  r = await gatePOST(stationReq(token, "lane-a"));
  assert.equal(r.status, 401);
  // Token dùng chung cũ: tắt bằng env.
  process.env.STATION_API_TOKEN = "legacy-shared";
  process.env.STATION_LEGACY_TOKEN = "off";
  r = await gatePOST(stationReq("legacy-shared", "lane-a"));
  assert.equal(r.status, 401);
  delete process.env.STATION_LEGACY_TOKEN;
  r = await gatePOST(stationReq("legacy-shared", "lane-a"));
  assert.equal(r.status, 200, "legacy còn chấp nhận giai đoạn chuyển đổi");
  const warn = await prisma.auditLog.findFirst({ where: { action: "station_legacy_token_used" } });
  assert.ok(warn, "có audit cảnh báo token cũ");
  delete process.env.STATION_API_TOKEN;
});
