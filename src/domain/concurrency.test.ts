import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync, execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Test đồng thời GĐ1 trên DB SQLite tạm riêng (code domain thật, không mock):
 * P03-07 giữ tồn, P04-10 hạn mức đại lý, P02-05 voucher, P06-03 soát vé.
 * DATABASE_URL phải đặt trước khi import bất kỳ module nào chạm Prisma.
 */
const tmp = mkdtempSync(join(tmpdir(), "tak-ticket-concurrency-"));
process.env.DATABASE_URL = `file:${join(tmp, "test.db")}`;
process.env.MISA_MODE = "off";

const repoRoot = join(import.meta.dirname, "..", "..");

let prisma: typeof import("@/lib/db").prisma;
let createOrder: typeof import("@/domain/orders").createOrder;
let payOrder: typeof import("@/domain/orders").payOrder;
let validateAndConsumeTicket: typeof import("@/domain/ticket-validate").validateAndConsumeTicket;

const actor = {
  id: "user-cashier",
  username: "cashier",
  name: "Thu ngân test",
  role: "cashier",
  siteId: null,
  agentId: null,
  customerId: null,
};
const USE_DATE = "2027-01-10";

before(async () => {
  execSync("npx prisma db push --skip-generate", {
    cwd: repoRoot,
    env: { ...process.env },
    stdio: "pipe",
  });
  ({ prisma } = await import("@/lib/db"));
  ({ createOrder, payOrder } = await import("@/domain/orders"));
  ({ validateAndConsumeTicket } = await import("@/domain/ticket-validate"));
  await prisma.user.create({
    data: { id: actor.id, username: actor.username, passwordHash: "x", name: actor.name, role: actor.role },
  });
});

after(async () => {
  await prisma.$disconnect();
  rmSync(tmp, { recursive: true, force: true });
});

async function makeProduct(code: string, opts: { price?: number; capacityPerSlot?: number } = {}) {
  return prisma.ticketProduct.create({
    data: {
      code,
      name: `Vé ${code}`,
      price: opts.price ?? 100_000,
      capacityPerSlot: opts.capacityPerSlot ?? 0,
      maxUses: 1,
      validDays: 1,
    },
  });
}

test("P03-07: hai đơn đồng thời không vượt sức chứa", async () => {
  const product = await makeProduct("CAP1", { capacityPerSlot: 1 });
  const buy = () =>
    createOrder({ actor, channel: "pos", useDate: USE_DATE, items: [{ productId: product.id, qty: 1 }] });
  const [a, b] = await Promise.all([buy(), buy()]);
  const oks = [a, b].filter((r) => r.ok);
  const fails = [a, b].filter((r) => !r.ok);
  assert.equal(oks.length, 1, "chỉ một đơn giữ được chỗ cuối");
  assert.equal(fails.length, 1);
  assert.match((fails[0] as { error: string }).error, /Hết chỗ/);
  const holds = await prisma.inventoryHold.count({
    where: { productId: product.id, useDate: USE_DATE, consumed: false },
  });
  assert.equal(holds, 1);
});

test("P04-10: hai đơn đồng thời không vượt hạn mức đại lý", async () => {
  const product = await makeProduct("CREDIT1", { price: 100_000 });
  const agent = await prisma.agent.create({
    data: { code: "AG1", name: "Đại lý test", status: "approved", creditLimit: 150_000, creditUsed: 0 },
  });
  const mk = async () => {
    const r = await createOrder({
      actor,
      channel: "agent",
      agentId: agent.id,
      useDate: USE_DATE,
      items: [{ productId: product.id, qty: 1 }],
    });
    assert.ok(r.ok);
    return r.order.id;
  };
  const [o1, o2] = [await mk(), await mk()];
  const [a, b] = await Promise.all([
    payOrder({ orderId: o1, method: "agent_credit" }),
    payOrder({ orderId: o2, method: "agent_credit" }),
  ]);
  const oks = [a, b].filter((r) => r.ok);
  const fails = [a, b].filter((r) => !r.ok);
  assert.equal(oks.length, 1, "chỉ một đơn được trừ hạn mức");
  assert.equal(fails.length, 1);
  assert.match((fails[0] as { error: string }).error, /vượt hạn mức/);

  const afterAgent = await prisma.agent.findUniqueOrThrow({ where: { id: agent.id } });
  assert.equal(afterAgent.creditUsed, 100_000, "chỉ trừ đúng một lần");

  const loserId = a.ok ? o2 : o1;
  const loser = await prisma.order.findUniqueOrThrow({
    where: { id: loserId },
    include: { payments: true, tickets: true },
  });
  assert.equal(loser.status, "pending_payment", "đơn thua không bị chuyển trạng thái");
  assert.equal(loser.payments.filter((p) => p.status === "success").length, 0);
  assert.equal(loser.tickets.length, 0, "đơn thua không phát hành vé");
});

test("P02-05: voucher còn 1 lượt, hai đơn đồng thời chỉ một đơn hưởng", async () => {
  const product = await makeProduct("VOUCHER1", { price: 100_000 });
  await prisma.voucher.create({
    data: { code: "LAST1", discountType: "fixed", discountValue: 10_000, maxUses: 1, usedCount: 0 },
  });
  const buy = () =>
    createOrder({
      actor,
      channel: "pos",
      useDate: USE_DATE,
      voucherCode: "LAST1",
      items: [{ productId: product.id, qty: 1 }],
    });
  const [a, b] = await Promise.all([buy(), buy()]);
  const oks = [a, b].filter((r) => r.ok);
  const fails = [a, b].filter((r) => !r.ok);
  assert.equal(oks.length, 1, "chỉ một đơn được giảm giá");
  assert.equal(fails.length, 1);
  assert.match((fails[0] as { error: string }).error, /hết lượt/);
  const voucher = await prisma.voucher.findUniqueOrThrow({ where: { code: "LAST1" } });
  assert.equal(voucher.usedCount, 1);
  const winner = (oks[0] as { order: { total: number; discount: number } }).order;
  assert.equal(winner.discount, 10_000);
  assert.equal(winner.total, 90_000);
});

test("P06-03: hai cổng quét đồng thời chỉ một Allow", async () => {
  const product = await makeProduct("GATE1");
  const order = await prisma.order.create({
    data: { code: "ORD-GATE-TEST", channel: "pos", status: "issued", useDate: USE_DATE, total: 100_000 },
  });
  const now = Date.now();
  await prisma.ticket.create({
    data: {
      ticketCode: "TKGATECONCURRENT1",
      orderId: order.id,
      productId: product.id,
      status: "issued",
      validFrom: new Date(now - 3_600_000),
      validTo: new Date(now + 86_400_000),
      maxUses: 1,
      usedCount: 0,
      qrPayload: "TKGATECONCURRENT1",
    },
  });
  const [a, b] = await Promise.all([
    validateAndConsumeTicket({ ticketCode: "TKGATECONCURRENT1", laneId: "lane-a" }),
    validateAndConsumeTicket({ ticketCode: "TKGATECONCURRENT1", laneId: "lane-b" }),
  ]);
  const allows = [a, b].filter((r) => r.result === "Allow");
  const denies = [a, b].filter((r) => r.result === "Deny");
  assert.equal(allows.length, 1, "chỉ một cổng được Allow");
  assert.equal(denies.length, 1);
  assert.equal(denies[0].reason, "already_used");
  const ticket = await prisma.ticket.findUniqueOrThrow({ where: { ticketCode: "TKGATECONCURRENT1" } });
  assert.equal(ticket.usedCount, 1);
  assert.equal(ticket.status, "used");
  const usages = await prisma.ticketUsage.count({ where: { ticketId: ticket.id } });
  assert.equal(usages, 1);
});

test("P03-07 (đa tiến trình): hai tiến trình cùng giữ chỗ cuối, chỉ một được", async () => {
  const product = await makeProduct("CAPMP", { capacityPerSlot: 1 });
  const childCode = `
    (async () => {
    const { createOrder } = await import(${JSON.stringify(join(repoRoot, "src/domain/orders.ts"))});
    const actor = { id: "user-cashier", username: "cashier", name: "Thu ngân test", role: "cashier", siteId: null, agentId: null, customerId: null };
    const r = await createOrder({ actor, channel: "pos", useDate: ${JSON.stringify(USE_DATE)}, items: [{ productId: process.env.TEST_PRODUCT_ID, qty: 1 }] });
    console.log("RESULT:" + JSON.stringify({ ok: r.ok }));
    process.exit(0);
    })();
  `;
  const runChild = () =>
    promisify(execFile)("npx", ["tsx", "--eval", childCode], {
      cwd: repoRoot,
      env: { ...process.env, TEST_PRODUCT_ID: product.id },
      timeout: 60_000,
    }).then(({ stdout }) => {
      const line = stdout.split("\n").find((l) => l.startsWith("RESULT:"));
      assert.ok(line, `tiến trình con không trả kết quả: ${stdout}`);
      return JSON.parse(line.slice("RESULT:".length)) as { ok: boolean };
    });
  const [a, b] = await Promise.all([runChild(), runChild()]);
  assert.equal([a, b].filter((r) => r.ok).length, 1, "chỉ một tiến trình giữ được chỗ cuối");
  const holds = await prisma.inventoryHold.count({
    where: { productId: product.id, useDate: USE_DATE, consumed: false },
  });
  assert.equal(holds, 1);
});
