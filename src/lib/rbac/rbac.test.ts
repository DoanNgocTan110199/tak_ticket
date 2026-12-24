import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** RBAC-1: seed/backfill idempotent, shadow không chặn, enforce chặn 403, legacy giữ cũ. */
const tmp = mkdtempSync(join(tmpdir(), "tak-ticket-rbac-"));
process.env.DATABASE_URL = `file:${join(tmp, "test.db")}`;
process.env.MISA_MODE = "off";
const repoRoot = join(import.meta.dirname, "..", "..", "..");

let prisma: typeof import("@/lib/db").prisma;
let syncRbac: typeof import("./seed").syncRbac;
let policy: typeof import("./policy");
let encodeSession: typeof import("@/lib/session").encodeSession;
let NextRequest: typeof import("next/server").NextRequest;

const cashier: import("@/lib/session").SessionUser = {
  id: "u-cashier", username: "cashier", name: "Thu ngân", role: "cashier",
  siteId: "site-a", agentId: null, customerId: null,
};
const customer: import("@/lib/session").SessionUser = {
  id: "u-customer", username: "customer", name: "Khách", role: "customer",
  siteId: null, agentId: null, customerId: "c1",
};

async function reqFor(user: import("@/lib/session").SessionUser) {
  const token = await encodeSession(user);
  return new NextRequest("http://localhost/api/test", {
    headers: { cookie: `tak_ticket_session=${token}` },
  });
}

before(async () => {
  execSync("npx prisma db push --skip-generate", { cwd: repoRoot, env: { ...process.env }, stdio: "pipe" });
  ({ prisma } = await import("@/lib/db"));
  ({ syncRbac } = await import("./seed"));
  policy = await import("./policy");
  ({ encodeSession } = await import("@/lib/session"));
  ({ NextRequest } = await import("next/server"));
  await prisma.site.create({ data: { id: "site-a", name: "Điểm A" } });
  await prisma.user.createMany({
    data: [
      { id: cashier.id, username: cashier.username, passwordHash: "x", name: cashier.name, role: "cashier", siteId: "site-a" },
      { id: customer.id, username: customer.username, passwordHash: "x", name: customer.name, role: "customer" },
      { id: "u-weird", username: "weird", passwordHash: "x", name: "Lạ", role: "superuser-xyz" },
    ],
  });
});

after(async () => {
  await prisma.$disconnect();
  rmSync(tmp, { recursive: true, force: true });
});

test("seed/backfill idempotent, role cũ không hợp lệ được báo rõ", async () => {
  const first = await syncRbac(prisma);
  const counts1 = {
    permission: await prisma.permission.count(),
    role: await prisma.role.count(),
    userRole: await prisma.userRole.count(),
  };
  const second = await syncRbac(prisma);
  const counts2 = {
    permission: await prisma.permission.count(),
    role: await prisma.role.count(),
    userRole: await prisma.userRole.count(),
  };
  assert.deepEqual(counts2, counts1);
  assert.equal(first.backfilledUsers, 2);
  assert.equal(second.backfilledUsers, 2);
  assert.deepEqual(first.unknownLegacyUsers.map((u) => u.username), ["weird"]);
  const cashierRole = await prisma.userRole.findFirst({ where: { userId: cashier.id }, include: { role: true } });
  assert.equal(cashierRole?.role.code, "cashier");
  assert.equal(cashierRole?.siteId, "site-a");
});

test("actorAccess + scope: cashier có quyền bán đúng site, sai site bị loại", async () => {
  const access = await policy.actorAccess(cashier);
  assert.equal(access.fromLegacyFallback, false);
  assert.ok(policy.hasPermission(access, "ticket.sell", { siteId: "site-a" }));
  assert.equal(policy.hasPermission(access, "ticket.sell", { siteId: "site-b" }), false);
  assert.deepEqual(policy.scopeWhere(access), { siteId: { in: ["site-a"] } });
  const custAccess = await policy.actorAccess(customer);
  assert.equal(policy.hasPermission(custAccess, "payment.confirm_manual"), false);
});

test("legacy giữ hành vi cũ, shadow không chặn nhưng ghi audit, enforce chặn 403", async () => {
  process.env.RBAC_MODE = "legacy";
  let res = await policy.requirePermission(await reqFor(customer), "payment.confirm_manual");
  assert.equal(res.error, null);

  process.env.RBAC_MODE = "shadow";
  res = await policy.requirePermission(await reqFor(customer), "payment.confirm_manual");
  assert.equal(res.error, null);
  const shadowLogs = await prisma.auditLog.count({ where: { action: "rbac_shadow_deny" } });
  assert.ok(shadowLogs >= 1);

  process.env.RBAC_MODE = "enforce";
  const before = await prisma.auditLog.count();
  res = await policy.requirePermission(await reqFor(customer), "payment.confirm_manual");
  assert.equal(res.error?.status, 403);
  // RBAC-7: enforce chặn ghi audit access_denied (truy vết), không ghi dữ liệu nghiệp vụ khác.
  assert.equal(await prisma.auditLog.count(), before + 1, "enforce chặn ghi đúng 1 audit access_denied");
  assert.ok(await prisma.auditLog.count({ where: { action: "access_denied" } }) >= 1);

  // RBAC-4: thu ngân không còn payment.confirm_manual, chỉ approval.request.
  res = await policy.requirePermission(await reqFor(cashier), "payment.confirm_manual");
  assert.equal(res.error?.status, 403);
  res = await policy.requirePermission(await reqFor(cashier), "approval.request");
  assert.equal(res.error, null);
  delete process.env.RBAC_MODE;
});
