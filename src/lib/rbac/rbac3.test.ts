import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** RBAC-3: scope site/quầy/ca — route thật trên DB tạm. */
const tmp = mkdtempSync(join(tmpdir(), "tak-ticket-rbac3-"));
process.env.DATABASE_URL = `file:${join(tmp, "test.db")}`;
process.env.MISA_MODE = "off";
const repoRoot = join(import.meta.dirname, "..", "..", "..");

let prisma: typeof import("@/lib/db").prisma;
let encodeSession: typeof import("@/lib/session").encodeSession;
let NextRequest: typeof import("next/server").NextRequest;
let ordersGET: typeof import("@/app/api/orders/route").GET;
let ordersPOST: typeof import("@/app/api/orders/route").POST;
let shiftsGET: typeof import("@/app/api/shifts/route").GET;
let shiftsPOST: typeof import("@/app/api/shifts/route").POST;
let closePOST: typeof import("@/app/api/shifts/[id]/close/route").POST;
let summaryGET: typeof import("@/app/api/reports/summary/route").GET;

type U = import("@/lib/session").SessionUser;
const cashierA: U = { id: "u-ca", username: "ca", name: "Thu ngân A", role: "cashier", siteId: "site-a", agentId: null, customerId: null };
const admin: U = { id: "u-ad", username: "ad", name: "Admin", role: "admin", siteId: null, agentId: null, customerId: null };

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
  ({ GET: ordersGET, POST: ordersPOST } = await import("@/app/api/orders/route"));
  ({ GET: shiftsGET, POST: shiftsPOST } = await import("@/app/api/shifts/route"));
  ({ POST: closePOST } = await import("@/app/api/shifts/[id]/close/route"));
  ({ GET: summaryGET } = await import("@/app/api/reports/summary/route"));

  await prisma.site.createMany({ data: [{ id: "site-a", name: "Điểm A" }, { id: "site-b", name: "Điểm B" }] });
  await prisma.ticketProduct.createMany({
    data: [
      { id: "pa", code: "VEA", name: "Vé A", price: 100000, siteId: "site-a" },
      { id: "pb", code: "VEB", name: "Vé B", price: 100000, siteId: "site-b" },
    ],
  });
  await prisma.user.createMany({
    data: [cashierA, admin].map((u) => ({ id: u.id, username: u.username, passwordHash: "x", name: u.name, role: u.role, siteId: u.siteId })),
  });
  await prisma.order.createMany({
    data: [
      { id: "oa", code: "ODA", channel: "pos", status: "issued", siteId: "site-a", total: 100000 },
      { id: "ob", code: "ODB", channel: "pos", status: "issued", siteId: "site-b", total: 100000 },
    ],
  });
  await syncRbac(prisma); // tạo Quầy 1 mỗi site + backfill
});

after(async () => {
  delete process.env.RBAC_MODE;
  await prisma.$disconnect();
  rmSync(tmp, { recursive: true, force: true });
});

test("enforce: thu ngân điểm A chỉ thấy đơn điểm A; legacy thấy cả; shadow thấy cả + audit", async () => {
  process.env.RBAC_MODE = "enforce";
  let res = await ordersGET(await reqFor(cashierA, "http://localhost/api/orders"));
  let data = await res.json();
  assert.deepEqual(data.items.map((o: { code: string }) => o.code), ["ODA"]);

  process.env.RBAC_MODE = "legacy";
  res = await ordersGET(await reqFor(cashierA, "http://localhost/api/orders"));
  data = await res.json();
  assert.equal(data.items.length, 2);

  process.env.RBAC_MODE = "shadow";
  const beforeAudits = await prisma.auditLog.count({ where: { action: "rbac_shadow_deny" } });
  res = await ordersGET(await reqFor(cashierA, "http://localhost/api/orders"));
  data = await res.json();
  assert.equal(data.items.length, 2, "shadow không lọc");
  assert.ok((await prisma.auditLog.count({ where: { action: "rbac_shadow_deny" } })) > beforeAudits);
});

test("enforce: bán POS chưa mở ca bị chặn 403 DB không đổi; mở ca rồi bán được, đơn gắn ca/quầy", async () => {
  process.env.RBAC_MODE = "enforce";
  const ordersBefore = await prisma.order.count();
  let res = await ordersPOST(await reqFor(cashierA, "http://localhost/api/orders", {
    channel: "pos", siteId: "site-a", items: [{ productId: "pa", qty: 1 }],
  }));
  assert.equal(res.status, 403);
  assert.equal(await prisma.order.count(), ordersBefore);

  // Tạo đơn cho site B cũng bị chặn scope
  res = await ordersPOST(await reqFor(cashierA, "http://localhost/api/orders", {
    channel: "pos", siteId: "site-b", items: [{ productId: "pb", qty: 1 }],
  }));
  assert.equal(res.status, 403);

  const counters = await (await shiftsGET(await reqFor(cashierA, "http://localhost/api/shifts"))).json();
  assert.equal(counters.counters.length, 1, "chỉ quầy điểm A");
  res = await shiftsPOST(await reqFor(cashierA, "http://localhost/api/shifts", {
    counterId: counters.counters[0].id, openingCash: 500000,
  }));
  assert.equal(res.status, 200);

  res = await ordersPOST(await reqFor(cashierA, "http://localhost/api/orders", {
    channel: "pos", siteId: "site-a", items: [{ productId: "pa", qty: 2 }],
  }));
  assert.equal(res.status, 200);
  const created = await res.json();
  const order = await prisma.order.findUniqueOrThrow({ where: { id: created.order.id } });
  assert.ok(order.shiftId && order.counterId, "đơn gắn ca/quầy");
});

test("đóng ca chốt tiền đúng: đầu ca + tiền mặt - hoàn, chênh lệch đếm", async () => {
  process.env.RBAC_MODE = "enforce";
  const shift = await prisma.shift.findFirstOrThrow({ where: { cashierId: cashierA.id, status: "open" } });
  const order = await prisma.order.findFirstOrThrow({ where: { shiftId: shift.id } });
  await prisma.payment.createMany({
    data: [
      { orderId: order.id, method: "cash", status: "success", amount: 200000 },
      { orderId: order.id, method: "vietqr", status: "success", amount: 100000 },
    ],
  });
  const res = await closePOST(
    await reqFor(cashierA, `http://localhost/api/shifts/${shift.id}/close`, { countedCash: 690000 }),
    { params: Promise.resolve({ id: shift.id }) },
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.shift.expectedCash, 700000);
  assert.equal(data.shift.cashDiff, -10000);
  assert.equal(data.shift.qrTotal, 100000);
  assert.equal(data.shift.status, "closed");
});

test("enforce: báo cáo thu ngân chỉ phạm vi điểm A, admin toàn hệ", async () => {
  process.env.RBAC_MODE = "enforce";
  let res = await summaryGET(await reqFor(cashierA, "http://localhost/api/reports/summary"));
  assert.equal(res.status, 200);
  let data = await res.json();
  assert.deepEqual(data.siteIds, ["site-a"]);
  res = await summaryGET(await reqFor(admin, "http://localhost/api/reports/summary"));
  data = await res.json();
  assert.equal(data.siteIds, null);
});
