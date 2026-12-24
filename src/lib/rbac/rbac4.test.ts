import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** RBAC-4: maker-checker duyệt 2 bước — route thật trên DB tạm. */
const tmp = mkdtempSync(join(tmpdir(), "tak-ticket-rbac4-"));
process.env.DATABASE_URL = `file:${join(tmp, "test.db")}`;
process.env.MISA_MODE = "off";
const repoRoot = join(import.meta.dirname, "..", "..", "..");

let prisma: typeof import("@/lib/db").prisma;
let encodeSession: typeof import("@/lib/session").encodeSession;
let NextRequest: typeof import("next/server").NextRequest;
let refundPOST: typeof import("@/app/api/tickets/[code]/refund/route").POST;
let confirmPOST: typeof import("@/app/api/payments/[id]/confirm/route").POST;
let decidePOST: typeof import("@/app/api/approvals/[id]/decide/route").POST;
let approvalsGET: typeof import("@/app/api/approvals/route").GET;

type U = import("@/lib/session").SessionUser;
const cashier: U = { id: "u-ca", username: "ca", name: "Thu ngân", role: "cashier", siteId: "site-a", agentId: null, customerId: null };
const manager: U = { id: "u-mg", username: "mg", name: "Quản lý điểm", role: "cashier", siteId: "site-a", agentId: null, customerId: null };
const admin: U = { id: "u-ad", username: "ad", name: "Admin", role: "admin", siteId: null, agentId: null, customerId: null };

async function reqFor(user: U, url = "http://localhost/api/test", body?: unknown) {
  const token = await encodeSession(user);
  return new NextRequest(url, {
    method: body ? "POST" : "GET",
    headers: { cookie: `tak_ticket_session=${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function makeTicket(code: string, total: number) {
  const order = await prisma.order.create({
    data: { code: `OD-${code}`, channel: "pos", status: "issued", siteId: "site-a", total },
  });
  await prisma.payment.create({
    data: { orderId: order.id, method: "cash", status: "success", amount: total, paidAt: new Date() },
  });
  await prisma.ticket.create({
    data: {
      ticketCode: code, orderId: order.id, productId: "pa", status: "issued",
      validFrom: new Date(), validTo: new Date(Date.now() + 86400_000), qrPayload: code,
    },
  });
  return order;
}

before(async () => {
  execSync("npx prisma db push --skip-generate", { cwd: repoRoot, env: { ...process.env }, stdio: "pipe" });
  ({ prisma } = await import("@/lib/db"));
  const { syncRbac } = await import("./seed");
  ({ encodeSession } = await import("@/lib/session"));
  ({ NextRequest } = await import("next/server"));
  ({ POST: refundPOST } = await import("@/app/api/tickets/[code]/refund/route"));
  ({ POST: confirmPOST } = await import("@/app/api/payments/[id]/confirm/route"));
  ({ POST: decidePOST } = await import("@/app/api/approvals/[id]/decide/route"));
  ({ GET: approvalsGET } = await import("@/app/api/approvals/route"));

  await prisma.site.create({ data: { id: "site-a", name: "Điểm A" } });
  await prisma.ticketProduct.create({ data: { id: "pa", code: "VEA", name: "Vé A", price: 100000, siteId: "site-a" } });
  await prisma.user.createMany({
    data: [cashier, manager, admin].map((u) => ({
      id: u.id, username: u.username, passwordHash: "x", name: u.name, role: u.role, siteId: u.siteId,
    })),
  });
  await syncRbac(prisma);
  // Quản lý điểm: gán role site_manager (legacy role vẫn cashier) có approval.approve.
  const mgrRole = await prisma.role.findUniqueOrThrow({ where: { code: "site_manager" } });
  await prisma.userRole.create({
    data: { id: "ur-mgr", userId: manager.id, roleId: mgrRole.id, siteId: "site-a" },
  });
  // Ngưỡng duyệt 500.000đ mặc định qua AppSetting để test không phụ thuộc env.
  await prisma.appSetting.create({ data: { key: "APPROVAL_THRESHOLD_VND", value: "500000" } });
});

after(async () => {
  delete process.env.RBAC_MODE;
  await prisma.$disconnect();
  rmSync(tmp, { recursive: true, force: true });
});

test("enforce: hoàn trên ngưỡng chỉ tạo đề xuất, vé/tiền không đổi; tự duyệt 403; quản lý duyệt mới hoàn đúng một lần", async () => {
  process.env.RBAC_MODE = "enforce";
  await makeTicket("BIG1", 900000);
  let res = await refundPOST(
    await reqFor(cashier, "http://localhost/api/tickets/BIG1/refund", { reason: "Khách đổi kế hoạch" }),
    { params: Promise.resolve({ code: "BIG1" }) },
  );
  assert.equal(res.status, 202);
  const data = await res.json();
  assert.equal(data.approvalRequired, true);
  const approvalId = data.approval.id;
  assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { ticketCode: "BIG1" } })).status, "issued");
  assert.equal(await prisma.refundRequest.count(), 0, "chưa duyệt chưa ghi hoàn");

  // Thiếu lý do bị chặn
  res = await refundPOST(
    await reqFor(cashier, "http://localhost/api/tickets/BIG1/refund", {}),
    { params: Promise.resolve({ code: "BIG1" }) },
  );
  assert.equal(res.status, 400);

  // Người đề xuất tự duyệt: cashier không có approval.approve -> 403
  res = await decidePOST(
    await reqFor(cashier, `http://localhost/api/approvals/${approvalId}/decide`, { decision: "approve", reason: "tự duyệt" }),
    { params: Promise.resolve({ id: approvalId }) },
  );
  assert.equal(res.status, 403);
  assert.equal((await prisma.approvalRequest.findUniqueOrThrow({ where: { id: approvalId } })).status, "pending");

  // Quản lý điểm duyệt -> thực thi
  res = await decidePOST(
    await reqFor(manager, `http://localhost/api/approvals/${approvalId}/decide`, { decision: "approve", reason: "Đã kiểm tra vé chưa dùng" }),
    { params: Promise.resolve({ id: approvalId }) },
  );
  assert.equal(res.status, 200);
  assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { ticketCode: "BIG1" } })).status, "cancelled");
  assert.equal(await prisma.refundRequest.count(), 1);

  // Duyệt lại lần hai không thực thi thêm
  res = await decidePOST(
    await reqFor(admin, `http://localhost/api/approvals/${approvalId}/decide`, { decision: "approve", reason: "duyệt lại" }),
    { params: Promise.resolve({ id: approvalId }) },
  );
  assert.equal(res.status, 409);
  assert.equal(await prisma.refundRequest.count(), 1, "thực thi đúng một lần");
});

test("enforce: từ chối không thực thi; dưới ngưỡng thu ngân xử lý trực tiếp", async () => {
  process.env.RBAC_MODE = "enforce";
  await makeTicket("BIG2", 800000);
  let res = await refundPOST(
    await reqFor(cashier, "http://localhost/api/tickets/BIG2/refund", { reason: "Hoàn theo yêu cầu khách" }),
    { params: Promise.resolve({ code: "BIG2" }) },
  );
  const approvalId = (await res.json()).approval.id;
  res = await decidePOST(
    await reqFor(manager, `http://localhost/api/approvals/${approvalId}/decide`, { decision: "reject", reason: "Vé đã qua ngày sử dụng" }),
    { params: Promise.resolve({ id: approvalId }) },
  );
  assert.equal(res.status, 200);
  assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { ticketCode: "BIG2" } })).status, "issued");

  await makeTicket("SMALL1", 100000);
  res = await refundPOST(
    await reqFor(cashier, "http://localhost/api/tickets/SMALL1/refund", { reason: "Khách mua nhầm" }),
    { params: Promise.resolve({ code: "SMALL1" }) },
  );
  assert.equal(res.status, 200, "dưới ngưỡng làm trực tiếp");
  assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { ticketCode: "SMALL1" } })).status, "cancelled");
});

test("enforce: xác nhận tiền thủ công trên ngưỡng chờ duyệt, chưa phát hành; hàng đợi duyệt đúng người", async () => {
  process.env.RBAC_MODE = "enforce";
  const order = await prisma.order.create({
    data: { code: "OD-PAY1", channel: "web", status: "pending_payment", siteId: "site-a", total: 900000 },
  });
  const payment = await prisma.payment.create({
    data: { orderId: order.id, method: "vietqr", status: "pending", amount: 900000 },
  });
  const res = await confirmPOST(
    await reqFor(cashier, `http://localhost/api/payments/${payment.id}/confirm`, { note: "Đã thấy tiền vào sao kê" }),
    { params: Promise.resolve({ id: payment.id }) },
  );
  assert.equal(res.status, 202);
  assert.equal((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status, "pending");

  const queue = await (await approvalsGET(await reqFor(manager, "http://localhost/api/approvals"))).json();
  assert.equal(queue.canApprove, true);
  assert.ok(queue.pending.some((a: { summary: string }) => a.summary.includes("OD-PAY1")));
  const mine = await (await approvalsGET(await reqFor(cashier, "http://localhost/api/approvals"))).json();
  assert.equal(mine.canApprove, false);
  assert.ok(mine.mine.length >= 1);
});

test("shadow/legacy giữ hành vi cũ: hoàn trên ngưỡng thực thi ngay, shadow ghi audit", async () => {
  await makeTicket("BIG3", 900000);
  process.env.RBAC_MODE = "shadow";
  const auditsBefore = await prisma.auditLog.count({ where: { action: "rbac_shadow_deny" } });
  let res = await refundPOST(
    await reqFor(cashier, "http://localhost/api/tickets/BIG3/refund", { reason: "Hoàn vé" }),
    { params: Promise.resolve({ code: "BIG3" }) },
  );
  assert.equal(res.status, 200);
  assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { ticketCode: "BIG3" } })).status, "cancelled");
  assert.ok((await prisma.auditLog.count({ where: { action: "rbac_shadow_deny" } })) > auditsBefore);

  await makeTicket("BIG4", 900000);
  process.env.RBAC_MODE = "legacy";
  res = await refundPOST(
    await reqFor(cashier, "http://localhost/api/tickets/BIG4/refund", {}),
    { params: Promise.resolve({ code: "BIG4" }) },
  );
  assert.equal(res.status, 200, "legacy không bắt lý do, không duyệt 2 bước");
});
