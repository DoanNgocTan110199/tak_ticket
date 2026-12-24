import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * RBAC-7: audit chuẩn + ma trận toàn route.
 * - Manifest liệt kê MỌI route; thêm route mới mà quên khai báo -> test đỏ.
 * - Route protected: gọi thẳng không đăng nhập phải 401.
 * - Route công khai chủ đích nằm ở whitelist PUBLIC_ROUTES kèm lý do.
 * - Mutation phải ghi audit (trừ ngoại lệ ghi rõ: webhook có WebhookCallLog,
 *   FaceBox P11 chờ thiết bị, approvals audit ở domain).
 */
const tmp = mkdtempSync(join(tmpdir(), "tak-ticket-rbac7-"));
process.env.DATABASE_URL = `file:${join(tmp, "test.db")}`;
process.env.MISA_MODE = "off";
process.env.RBAC_MODE = "enforce";
const repoRoot = join(import.meta.dirname, "..", "..", "..");
const apiRoot = join(repoRoot, "src", "app", "api");

const PUBLIC_ROUTES: Record<string, string> = {
  "auth/login": "đăng nhập",
  "auth/logout": "đăng xuất, chỉ xóa cookie",
  "shop/products": "danh mục vé công khai cho SEO/bán vé",
  "shop/register": "khách tự đăng ký tài khoản",
  "payments/webhook/casso": "webhook ngân hàng, xác thực theo cấu hình tích hợp + WebhookCallLog",
  "payments/webhook/sepay": "webhook ngân hàng, xác thực theo cấu hình tích hợp + WebhookCallLog",
  "face/parking/snap": "P11 FaceBox chờ thiết bị — chưa xác thực nguồn, phải khóa trước khi nối thật",
  "face/parking/card": "P11 FaceBox chờ thiết bị — alias của snap",
  "face/parking/verify": "P11 FaceBox chờ thiết bị — alias của snap",
};

const PROTECTED_ROUTES = [
  "agents", "app-settings", "approvals/[id]/decide", "approvals", "audit",
  "auth/change-password", "auth/me", "auth/profile", "counters",
  "crud/controllers", "crud/faceboxes", "crud/gates", "crud/lanes",
  "customers", "events", "gate/validate",
  "integrations/bank-transactions/[id]", "integrations/jobs/[id]", "integrations/jobs/run", "integrations",
  "lane/barrier", "notify/test", "offline/snapshot", "offline/sync",
  "orders/[id]/cancel", "orders/[id]/pay", "orders",
  "payments/[id]/confirm", "payments/[id]", "payments/[id]/simulate",
  "products", "reports/reconciliation", "reports/summary",
  "roles/[id]", "roles/assign", "roles", "roles/users/[id]",
  "settings", "shifts/[id]/close", "shifts", "sites", "stations", "tak/status",
  "tickets/[code]/exchange", "tickets/[code]/qr", "tickets/[code]/refund", "tickets",
  "users", "vouchers",
];

const AUDIT_EXCEPTIONS: Record<string, string> = {
  "approvals/[id]/decide": "audit ghi ở domain/approvals.ts",
  "face/parking/card": "P11 chờ thiết bị",
  "face/parking/snap": "P11 chờ thiết bị",
  "face/parking/verify": "P11 chờ thiết bị",
  "payments/webhook/casso": "WebhookCallLog riêng",
  "payments/webhook/sepay": "WebhookCallLog riêng",
};

function listRoutes(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listRoutes(full, prefix ? `${prefix}/${name}` : name));
    else if (name === "route.ts") out.push(prefix);
  }
  return out.sort();
}

let prisma: typeof import("@/lib/db").prisma;
let encodeSession: typeof import("@/lib/session").encodeSession;
let hashPassword: typeof import("@/lib/password").hashPassword;
let NextRequest: typeof import("next/server").NextRequest;

type U = import("@/lib/session").SessionUser;
const admin: U = { id: "u-ad7", username: "ad7", name: "Admin", role: "admin", siteId: null, agentId: null, customerId: null, tokenVersion: 0 };
const customer: U = { id: "u-cu7", username: "cu7", name: "Khách", role: "customer", siteId: null, agentId: null, customerId: "cust-7", tokenVersion: 0 };

async function reqFor(user: U | null, route: string, method: string) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (user) headers.cookie = `tak_ticket_session=${await encodeSession(user)}`;
  return new NextRequest(`http://localhost/api/${route.replace(/\[.*?\]/g, "x")}`, {
    method,
    headers,
    body: method === "GET" ? undefined : JSON.stringify({}),
  });
}
const ctx = { params: Promise.resolve({ id: "x", code: "x" }) };

before(async () => {
  execSync("npx prisma db push --skip-generate", { cwd: repoRoot, env: { ...process.env }, stdio: "pipe" });
  ({ prisma } = await import("@/lib/db"));
  const { syncRbac } = await import("./seed");
  ({ encodeSession } = await import("@/lib/session"));
  ({ hashPassword } = await import("@/lib/password"));
  ({ NextRequest } = await import("next/server"));
  await prisma.customer.create({ data: { id: "cust-7", code: "C7", name: "Khách 7" } });
  await prisma.user.createMany({
    data: [admin, customer].map((u) => ({
      id: u.id, username: u.username, passwordHash: hashPassword("Matkhau123"), name: u.name,
      role: u.role, siteId: u.siteId, customerId: u.customerId,
    })),
  });
  await syncRbac(prisma);
});
after(async () => {
  delete process.env.RBAC_MODE;
  await prisma.$disconnect();
  rmSync(tmp, { recursive: true, force: true });
});

test("manifest khớp toàn bộ route trên đĩa (thêm route phải khai báo)", () => {
  const onDisk = listRoutes(apiRoot);
  const declared = [...PROTECTED_ROUTES, ...Object.keys(PUBLIC_ROUTES)].sort();
  assert.deepEqual(onDisk, declared, `route trên đĩa=${onDisk.length}, khai báo=${declared.length}`);
});

test("mutation route nào cũng ghi audit hoặc có ngoại lệ ghi rõ", () => {
  const missing: string[] = [];
  for (const route of listRoutes(apiRoot)) {
    const src = readFileSync(join(apiRoot, route, "route.ts"), "utf8");
    const isMutation = /export async function (POST|PUT|PATCH|DELETE)|export \{ POST \}/.test(src);
    if (isMutation && !src.includes("writeAudit") && !AUDIT_EXCEPTIONS[route]) missing.push(route);
  }
  assert.deepEqual(missing, [], `mutation thiếu audit: ${missing.join(", ")}`);
});

test("ma trận: mọi route protected gọi không đăng nhập đều 401", async () => {
  const failures: string[] = [];
  let calls = 0;
  for (const route of PROTECTED_ROUTES) {
    const mod = await import(pathToFileURL(join(apiRoot, route, "route.ts")).href);
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"] as const) {
      if (typeof mod[method] !== "function") continue;
      calls += 1;
      const res = await mod[method](await reqFor(null, route, method), ctx);
      if (res.status !== 401) failures.push(`${method} /api/${route} -> ${res.status} (kỳ vọng 401)`);
    }
  }
  assert.ok(calls >= 70, `số lượt gọi ma trận=${calls}`);
  assert.deepEqual(failures, []);
});

test("enforce: khách gọi API quản trị/tiền bạc bị 403 + ghi audit access_denied, DB không đổi", async () => {
  const cases: Array<[string, string]> = [
    ["roles", "POST"], ["users", "POST"], ["vouchers", "POST"], ["settings", "POST"],
    ["crud/gates", "POST"], ["app-settings", "PUT"], ["stations", "POST"],
    ["integrations/jobs/run", "POST"], ["audit", "GET"], ["reports/summary", "GET"],
  ];
  const rolesBefore = await prisma.role.count();
  const deniedBefore = await prisma.auditLog.count({ where: { action: "access_denied" } });
  for (const [route, method] of cases) {
    const mod = await import(pathToFileURL(join(apiRoot, route, "route.ts")).href);
    const res = await mod[method](await reqFor(customer, route, method), ctx);
    assert.equal(res.status, 403, `${method} /api/${route} phải 403 với khách`);
  }
  assert.equal(await prisma.role.count(), rolesBefore);
  const deniedAfter = await prisma.auditLog.count({ where: { action: "access_denied" } });
  assert.ok(deniedAfter >= deniedBefore + cases.length, `audit access_denied ${deniedBefore} -> ${deniedAfter}`);
});

test("enforce: admin qua cổng quyền ở API quản trị (không 401/403)", async () => {
  for (const route of ["roles", "users", "audit", "reports/summary", "vouchers", "settings", "crud/gates"]) {
    const mod = await import(pathToFileURL(join(apiRoot, route, "route.ts")).href);
    const res = await mod.GET(await reqFor(admin, route, "GET"), ctx);
    assert.ok(res.status !== 401 && res.status !== 403, `GET /api/${route} admin -> ${res.status}`);
  }
});

test("audit che secret/mật khẩu/token và đăng nhập sai có audit", async () => {
  const { writeAudit, redactAuditDetail } = await import("@/lib/audit");
  const redacted = JSON.stringify(redactAuditDetail({
    password: "x", nested: { apiKey: "y", token: "z", keep: "ok" }, list: [{ secret: "s" }],
  }));
  assert.ok(!redacted.includes('"x"') && redacted.includes("[redacted]") && redacted.includes("ok"));

  await writeAudit({ actor: admin, action: "rbac7_redact_probe", entity: "Test", detail: { password: "Matkhau123", note: "hi" } });
  const probe = await prisma.auditLog.findFirst({ where: { action: "rbac7_redact_probe" }, orderBy: { at: "desc" } });
  assert.ok(probe?.detailJson && !probe.detailJson.includes("Matkhau123") && probe.detailJson.includes("[redacted]"));

  const { POST: login } = await import("@/app/api/auth/login/route");
  const beforeCount = await prisma.auditLog.count({ where: { action: "login_failed" } });
  const res = await login(new NextRequest("http://localhost/api/auth/login", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "ad7", password: "sai-mat-khau" }),
  }));
  assert.equal(res.status, 401);
  assert.equal(await prisma.auditLog.count({ where: { action: "login_failed" } }), beforeCount + 1);
  const failed = await prisma.auditLog.findFirst({ where: { action: "login_failed" }, orderBy: { at: "desc" } });
  assert.ok(failed?.detailJson && !failed.detailJson.includes("sai-mat-khau"), "audit login sai không chứa mật khẩu");
});

test("voucher/cấu hình trạm ghi audit before/after", async () => {
  const vouchers = await import("@/app/api/vouchers/route");
  let res = await vouchers.POST(await reqFor(admin, "vouchers", "POST"));
  assert.ok(res.status < 500);
  const req = new NextRequest("http://localhost/api/vouchers", {
    method: "POST",
    headers: { cookie: `tak_ticket_session=${await encodeSession(admin)}`, "content-type": "application/json" },
    body: JSON.stringify({ code: "RBAC7", discountType: "percent", discountValue: 10 }),
  });
  res = await vouchers.POST(req);
  assert.equal(res.status, 200);
  const log = await prisma.auditLog.findFirst({ where: { action: "voucher_create" }, orderBy: { at: "desc" } });
  assert.ok(log?.detailJson?.includes("before") && log.detailJson.includes("RBAC7"));
});
