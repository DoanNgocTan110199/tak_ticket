import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Test bảo mật GĐ2 trên DB SQLite tạm (code thật, không mock):
 * P01-05 MFA admin/tech, secret phiên production, P01-03/P04-11 ma trận quyền.
 * DATABASE_URL phải đặt trước khi import module chạm Prisma.
 */
const tmp = mkdtempSync(join(tmpdir(), "tak-ticket-security-"));
process.env.DATABASE_URL = `file:${join(tmp, "test.db")}`;
process.env.MISA_MODE = "off";
delete process.env.SESSION_SECRET;
delete process.env.STATION_UI_SECRET;

const repoRoot = join(import.meta.dirname, "..", "..");

let prisma: typeof import("@/lib/db").prisma;
let totp: typeof import("@/lib/totp");
let mfa: typeof import("@/lib/mfa");
let session: typeof import("@/lib/session");
let NextRequest: typeof import("next/server").NextRequest;

const users: Record<string, { id: string; username: string; name: string; role: string; siteId: null; agentId: string | null; customerId: string | null }> = {};

async function reqAs(role: string, url: string, init: { method?: string; body?: unknown; mfaState?: "enroll" | "ok" } = {}) {
  const actor = users[role];
  const token = await session.encodeSession({ ...actor, mfaState: init.mfaState ?? "ok" });
  return new NextRequest(url, {
    method: init.method ?? "GET",
    headers: { cookie: `tak_ticket_session=${token}`, "Content-Type": "application/json" },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
}

before(async () => {
  execSync("npx prisma db push --skip-generate", { cwd: repoRoot, env: { ...process.env }, stdio: "pipe" });
  ({ prisma } = await import("@/lib/db"));
  totp = await import("@/lib/totp");
  mfa = await import("@/lib/mfa");
  session = await import("@/lib/session");
  ({ NextRequest } = await import("next/server"));

  const agent = await prisma.agent.create({ data: { code: "AG1", name: "Đại lý 1", status: "approved", creditLimit: 1_000_000 } });
  const custA = await prisma.customer.create({ data: { code: "CUA", name: "Khách A" } });
  const custB = await prisma.customer.create({ data: { code: "CUB", name: "Khách B" } });
  for (const role of ["admin", "cashier", "agent", "operator", "tech", "customer"]) {
    const u = await prisma.user.create({
      data: {
        username: role,
        passwordHash: "x",
        name: role,
        role,
        agentId: role === "agent" ? agent.id : null,
        customerId: role === "customer" ? custA.id : null,
        mfaEnabled: role === "admin" || role === "tech",
      },
    });
    users[role] = { id: u.id, username: u.username, name: u.name, role, siteId: null, agentId: u.agentId, customerId: u.customerId };
  }
  const product = await prisma.ticketProduct.create({
    data: { code: "SEC1", name: "Vé bảo mật", price: 100_000, maxUses: 1, validDays: 1 },
  });
  const orderB = await prisma.order.create({
    data: { code: "ORDB", channel: "web", status: "issued", customerId: custB.id, total: 100_000, useDate: "2027-01-10" },
  });
  await prisma.ticket.create({
    data: {
      ticketCode: "TKSECB01",
      orderId: orderB.id,
      productId: product.id,
      customerId: custB.id,
      validFrom: new Date(),
      validTo: new Date(Date.now() + 86400_000),
      qrPayload: "TKSECB01",
    },
  });
  users.__orderB = { ...users.customer, id: orderB.id };
});

after(async () => {
  await prisma.$disconnect();
  rmSync(tmp, { recursive: true, force: true });
});

test("TOTP đúng chuẩn RFC 6238, sai mã và ngoài cửa sổ bị từ chối", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // "12345678901234567890"
  assert.equal(totp.totpCode(secret, 59_000), "287082");
  assert.equal(totp.verifyTotp(secret, "287082", 59_000), true);
  assert.equal(totp.verifyTotp(secret, "000000", 59_000), false);
  assert.equal(totp.verifyTotp(secret, "287082", 59_000 + 180_000), false, "mã cũ ngoài cửa sổ ±30s");
  assert.equal(totp.verifyTotp(secret, "28708", 59_000), false);
});

test("P01-05: admin/tech chưa enroll bị buộc enroll, vai trò khác không", async () => {
  const admin = await prisma.user.findUniqueOrThrow({ where: { username: "admin" } });
  const tech = await prisma.user.findUniqueOrThrow({ where: { username: "tech" } });
  const cashier = await prisma.user.findUniqueOrThrow({ where: { username: "cashier" } });
  assert.equal(mfa.mfaLoginState(admin), "enroll");
  assert.equal(mfa.mfaLoginState(tech), "enroll");
  assert.equal(mfa.mfaLoginState(cashier), "ok");
});

test("P01-05: enroll sai mã không bật, đúng mã mới bật và secret lưu mã hoá", async () => {
  const admin = users.admin;
  const started = await mfa.startMfaEnroll(admin.id);
  assert.equal(started.ok, true);
  if (!started.ok) return;
  const wrong = await mfa.confirmMfaEnroll(admin.id, "000000");
  assert.equal(wrong.ok, false);
  let row = await prisma.user.findUniqueOrThrow({ where: { id: admin.id } });
  assert.equal(mfa.mfaEnrolled(row), false, "sai mã thì chưa bật");

  const code = totp.totpCode(started.secret);
  const confirmed = await mfa.confirmMfaEnroll(admin.id, code);
  assert.equal(confirmed.ok, true);
  row = await prisma.user.findUniqueOrThrow({ where: { id: admin.id } });
  assert.equal(mfa.mfaEnrolled(row), true);
  assert.ok(row.mfaSecretEnc?.startsWith("enc:v1:"), "secret lưu dạng mã hoá");
  assert.ok(!row.mfaSecretEnc?.includes(started.secret), "không lưu secret rõ");
  assert.equal(row.mfaPendingSecretEnc, null);
  assert.equal(mfa.mfaLoginState(row), "verify", "đã enroll thì đăng nhập phải nhập mã");
  assert.equal(mfa.verifyUserTotp(row, totp.totpCode(started.secret)), true);
  assert.equal(mfa.verifyUserTotp(row, "000000"), false);
});

test("P01-05: phiên hạn chế enroll không vào được API quản trị", async () => {
  const { POST } = await import("@/app/api/products/route");
  const beforeCount = await prisma.ticketProduct.count();
  const res = await POST(
    await reqAs("tech", "http://localhost/api/products", {
      method: "POST",
      mfaState: "enroll",
      body: { code: "HACK1", name: "x", price: 1 },
    }),
  );
  assert.equal(res.status, 403);
  assert.equal(await prisma.ticketProduct.count(), beforeCount, "không ghi dữ liệu");
});

test("Secret phiên production: thiếu/yếu bị chặn, đủ mạnh mới ký được", async () => {
  const prevEnv = process.env.NODE_ENV;
  const prevSecret = process.env.SESSION_SECRET;
  try {
    (process.env as Record<string, string>).NODE_ENV = "production";
    delete process.env.SESSION_SECRET;
    delete process.env.STATION_UI_SECRET;
    await assert.rejects(() => session.encodeSession(users.admin), /SESSION_SECRET/);
    process.env.SESSION_SECRET = "ngan";
    await assert.rejects(() => session.encodeSession(users.admin), /SESSION_SECRET/);
    process.env.SESSION_SECRET = "x".repeat(40);
    const token = await session.encodeSession(users.admin);
    const decoded = await session.decodeSession(token);
    assert.equal(decoded?.username, "admin");
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    if (prevSecret == null) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
  }
});

test("P01-03: cashier/customer gọi API cấu hình bị 403, không ghi dữ liệu", async () => {
  const products = await import("@/app/api/products/route");
  const usersRoute = await import("@/app/api/users/route");
  const beforeProducts = await prisma.ticketProduct.count();
  const beforeUsers = await prisma.user.count();
  for (const role of ["cashier", "customer", "agent", "operator", "tech"]) {
    const res = await products.POST(
      await reqAs(role, "http://localhost/api/products", { method: "POST", body: { code: `HACK-${role}`, name: "x", price: 1 } }),
    );
    assert.equal(res.status, 403, `${role} tạo sản phẩm phải 403`);
  }
  const resUser = await usersRoute.POST(
    await reqAs("cashier", "http://localhost/api/users", { method: "POST", body: { username: "hack", password: "x", role: "admin" } }),
  );
  assert.equal(resUser.status, 403);
  assert.equal(await prisma.ticketProduct.count(), beforeProducts);
  assert.equal(await prisma.user.count(), beforeUsers);
});

test("P04-11: customer/agent không ghi nhận tiền mặt/POS", async () => {
  const { POST } = await import("@/app/api/orders/[id]/pay/route");
  const orderId = users.__orderB.id;
  for (const role of ["customer", "agent"]) {
    for (const method of ["cash", "pos"]) {
      const res = await POST(
        await reqAs(role, `http://localhost/api/orders/${orderId}/pay`, { method: "POST", body: { method } }),
        { params: Promise.resolve({ id: orderId }) },
      );
      assert.equal(res.status, 403, `${role} dùng ${method} phải 403`);
    }
  }
  assert.equal(await prisma.payment.count({ where: { orderId } }), 0, "không ghi thanh toán");
});

test("Ma trận quyền: soát vé, báo cáo toàn hệ thống, vé của người khác", async () => {
  const gate = await import("@/app/api/gate/validate/route");
  for (const role of ["cashier", "customer", "agent"]) {
    const res = await gate.POST(
      await reqAs(role, "http://localhost/api/gate/validate", { method: "POST", body: { ticketCode: "TKSECB01", laneId: "L1" } }),
    );
    assert.equal(res.status, 403, `${role} soát vé phải 403`);
  }
  const ticket = await prisma.ticket.findUniqueOrThrow({ where: { ticketCode: "TKSECB01" } });
  assert.equal(ticket.usedCount, 0, "vé không bị trừ lượt");

  const summary = await import("@/app/api/reports/summary/route");
  for (const role of ["cashier", "agent", "operator", "customer"]) {
    const res = await summary.GET(await reqAs(role, "http://localhost/api/reports/summary"));
    assert.equal(res.status, 403, `${role} xem báo cáo toàn hệ thống phải 403`);
  }
  const adminRes = await summary.GET(await reqAs("admin", "http://localhost/api/reports/summary"));
  assert.equal(adminRes.status, 200);

  const tickets = await import("@/app/api/tickets/route");
  const searchRes = await tickets.GET(await reqAs("customer", "http://localhost/api/tickets?q=TKSECB01"));
  const searchBody = (await searchRes.json()) as { items: unknown[] };
  assert.equal(searchBody.items.length, 0, "khách không tìm thấy vé của người khác");

  const qr = await import("@/app/api/tickets/[code]/qr/route");
  const qrRes = await qr.GET(await reqAs("customer", "http://localhost/api/tickets/TKSECB01/qr"), {
    params: Promise.resolve({ code: "TKSECB01" }),
  });
  assert.equal(qrRes.status, 403, "khách không lấy QR vé của người khác");
});
