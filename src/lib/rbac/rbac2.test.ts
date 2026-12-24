import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * RBAC-2: enforce API tiền bạc/cấu hình + vá IDOR.
 * Gọi route handler thật trên DB SQLite tạm:
 * đúng permission chạy, thiếu permission ở enforce 403 + DB không đổi,
 * shadow không chặn + ghi audit, legacy giữ hành vi cũ, IDOR phạm vi rỗng.
 */
const tmp = mkdtempSync(join(tmpdir(), "tak-ticket-rbac2-"));
process.env.DATABASE_URL = `file:${join(tmp, "test.db")}`;
process.env.MISA_MODE = "off";
const repoRoot = join(import.meta.dirname, "..", "..", "..");

let prisma: typeof import("@/lib/db").prisma;
let encodeSession: typeof import("@/lib/session").encodeSession;
let NextRequest: typeof import("next/server").NextRequest;
let customersGET: typeof import("@/app/api/customers/route").GET;
let ordersGET: typeof import("@/app/api/orders/route").GET;
let ordersPOST: typeof import("@/app/api/orders/route").POST;
let confirmPOST: typeof import("@/app/api/payments/[id]/confirm/route").POST;
let summaryGET: typeof import("@/app/api/reports/summary/route").GET;
let agentsGET: typeof import("@/app/api/agents/route").GET;

type U = import("@/lib/session").SessionUser;
const cashier: U = { id: "u-cashier", username: "cashier", name: "Thu ngân", role: "cashier", siteId: "site-a", agentId: null, customerId: null };
const operator: U = { id: "u-operator", username: "operator", name: "Soát cổng", role: "operator", siteId: "site-a", agentId: null, customerId: null };
const customer: U = { id: "u-customer", username: "customer", name: "Khách", role: "customer", siteId: null, agentId: null, customerId: "c1" };
const customerUnlinked: U = { id: "u-customer2", username: "customer2", name: "Khách chưa liên kết", role: "customer", siteId: null, agentId: null, customerId: null };
const agentUnlinked: U = { id: "u-agent2", username: "agent2", name: "Đại lý chưa liên kết", role: "agent", siteId: null, agentId: null, customerId: null };
const accountant: U = { id: "u-accountant", username: "accountant", name: "Kế toán", role: "accountant", siteId: null, agentId: null, customerId: null };

async function reqFor(user: U, url = "http://localhost/api/test", body?: unknown) {
  const token = await encodeSession(user);
  return new NextRequest(url, {
    method: body ? "POST" : "GET",
    headers: { cookie: `tak_ticket_session=${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

before(async () => {
  execSync("npx prisma db push --skip-generate", { cwd: repoRoot, env: { ...process.env }, stdio: "pipe" });
  ({ prisma } = await import("@/lib/db"));
  const { syncRbac } = await import("./seed");
  ({ encodeSession } = await import("@/lib/session"));
  ({ NextRequest } = await import("next/server"));
  ({ GET: customersGET } = await import("@/app/api/customers/route"));
  ({ GET: ordersGET, POST: ordersPOST } = await import("@/app/api/orders/route"));
  ({ POST: confirmPOST } = await import("@/app/api/payments/[id]/confirm/route"));
  ({ GET: summaryGET } = await import("@/app/api/reports/summary/route"));
  ({ GET: agentsGET } = await import("@/app/api/agents/route"));

  await prisma.site.create({ data: { id: "site-a", name: "Điểm A" } });
  await prisma.customer.createMany({
    data: [
      { id: "c1", code: "KH1", name: "Khách Một", phone: "0900000001" },
      { id: "c2", code: "KH2", name: "Khách Hai", phone: "0900000002" },
    ],
  });
  await prisma.agent.create({ data: { id: "ag1", code: "DL1", name: "Đại lý Một", status: "approved" } });
  await prisma.ticketProduct.create({
    data: { id: "p1", code: "VE1", name: "Vé người lớn", price: 150000, siteId: "site-a" },
  });
  await prisma.user.createMany({
    data: [cashier, operator, customer, customerUnlinked, agentUnlinked, accountant].map((u) => ({
      id: u.id, username: u.username, passwordHash: "x", name: u.name, role: u.role,
      siteId: u.siteId, agentId: u.agentId, customerId: u.customerId,
    })),
  });
  await prisma.order.createMany({
    data: [
      { id: "o1", code: "OD1", channel: "web", status: "issued", customerId: "c1", total: 150000 },
      { id: "o2", code: "OD2", channel: "web", status: "issued", customerId: "c2", total: 150000 },
    ],
  });
  await syncRbac(prisma);
  // RBAC-3: thu ngân bán POS ở enforce cần ca mở.
  const counter = await prisma.counter.findFirstOrThrow({ where: { siteId: "site-a" } });
  await prisma.shift.create({ data: { counterId: counter.id, siteId: "site-a", cashierId: cashier.id, openingCash: 0 } });
  // Kế toán là role mới: gán tay UserRole như admin sẽ làm ở RBAC-6.
  const accountantRole = await prisma.role.findUniqueOrThrow({ where: { code: "accountant" } });
  await prisma.userRole.create({
    data: { id: "ur_accountant", userId: accountant.id, roleId: accountantRole.id, siteId: null },
  });
});

after(async () => {
  delete process.env.RBAC_MODE;
  await prisma.$disconnect();
  rmSync(tmp, { recursive: true, force: true });
});

test("enforce: operator bị chặn xem PII khách, cashier xem được; legacy giữ cũ, shadow audit không chặn", async () => {
  process.env.RBAC_MODE = "enforce";
  let res = await customersGET(await reqFor(operator, "http://localhost/api/customers"));
  assert.equal(res.status, 403, "operator không còn customer.view ở enforce");
  res = await customersGET(await reqFor(cashier, "http://localhost/api/customers"));
  assert.equal(res.status, 200);

  process.env.RBAC_MODE = "legacy";
  res = await customersGET(await reqFor(operator, "http://localhost/api/customers"));
  assert.equal(res.status, 200, "legacy giữ hành vi cũ để rollback");

  process.env.RBAC_MODE = "shadow";
  const auditsBefore = await prisma.auditLog.count({ where: { action: "rbac_shadow_deny" } });
  res = await customersGET(await reqFor(operator, "http://localhost/api/customers"));
  assert.equal(res.status, 200, "shadow không chặn");
  assert.ok((await prisma.auditLog.count({ where: { action: "rbac_shadow_deny" } })) > auditsBefore);
});

test("enforce: khách không xác nhận thanh toán thủ công (403, DB không đổi), cashier qua cổng quyền", async () => {
  process.env.RBAC_MODE = "enforce";
  const ordersBefore = await prisma.order.count();
  const ctx = { params: Promise.resolve({ id: "pay-none" }) };
  let res = await confirmPOST(
    await reqFor(customer, "http://localhost/api/payments/pay-none/confirm", { note: "đã kiểm tra sao kê" }),
    ctx,
  );
  assert.equal(res.status, 403);
  assert.equal(await prisma.order.count(), ordersBefore);
  // Cashier có payment.confirm_manual: qua cổng quyền, lỗi nghiệp vụ vì ghi chú ngắn.
  res = await confirmPOST(
    await reqFor(cashier, "http://localhost/api/payments/pay-none/confirm", { note: "ngan" }),
    { params: Promise.resolve({ id: "pay-none" }) },
  );
  assert.notEqual(res.status, 403);
});

test("enforce: role mới kế toán xem báo cáo, legacy vẫn chặn theo role cũ", async () => {
  process.env.RBAC_MODE = "enforce";
  let res = await summaryGET(await reqFor(accountant, "http://localhost/api/reports/summary"));
  assert.equal(res.status, 200, "accountant có report.view_all");
  // RBAC-3: cashier xem báo cáo phạm vi điểm mình (report.view_site), không toàn hệ.
  res = await summaryGET(await reqFor(cashier, "http://localhost/api/reports/summary"));
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).siteIds, ["site-a"]);

  process.env.RBAC_MODE = "legacy";
  res = await summaryGET(await reqFor(accountant, "http://localhost/api/reports/summary"));
  assert.equal(res.status, 403, "legacy chỉ admin");
});

test("IDOR: agent/customer thiếu liên kết thấy phạm vi rỗng, khách chỉ thấy đơn của mình", async () => {
  process.env.RBAC_MODE = "enforce";
  let res = await ordersGET(await reqFor(agentUnlinked, "http://localhost/api/orders"));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).items.length, 0);
  res = await ordersGET(await reqFor(customerUnlinked, "http://localhost/api/orders"));
  assert.equal((await res.json()).items.length, 0);
  res = await ordersGET(await reqFor(customer, "http://localhost/api/orders"));
  const items = (await res.json()).items;
  assert.equal(items.length, 1);
  assert.equal(items[0].id, "o1");

  res = await agentsGET(await reqFor(agentUnlinked, "http://localhost/api/agents"));
  assert.equal((await res.json()).items.length, 0);
});

test("IDOR tạo đơn: khách không gắn đơn cho người khác/kênh đại lý, thu ngân không gắn agentId lấy chiết khấu", async () => {
  process.env.RBAC_MODE = "enforce";
  // Khách cố đặt channel=agent kèm customerId người khác -> chặn kênh.
  let res = await ordersPOST(
    await reqFor(customer, "http://localhost/api/orders", {
      channel: "agent", customerId: "c2", agentId: "ag1",
      items: [{ productId: "p1", qty: 1 }],
    }),
  );
  assert.equal(res.status, 403);
  // Khách đặt web nhưng gắn customerId người khác -> đơn vẫn thuộc chính khách.
  res = await ordersPOST(
    await reqFor(customer, "http://localhost/api/orders", {
      channel: "web", customerId: "c2", siteId: "site-a",
      items: [{ productId: "p1", qty: 1 }],
    }),
  );
  assert.equal(res.status, 200);
  const created = (await res.json()).order;
  assert.equal(created.customerId, "c1");
  assert.equal(created.agentId, null);
  // Thu ngân gắn agentId -> bị bỏ, không hưởng chiết khấu đại lý.
  res = await ordersPOST(
    await reqFor(cashier, "http://localhost/api/orders", {
      channel: "pos", agentId: "ag1", siteId: "site-a",
      items: [{ productId: "p1", qty: 1 }],
    }),
  );
  assert.equal(res.status, 200);
  assert.equal((await res.json()).order.agentId, null);
});
