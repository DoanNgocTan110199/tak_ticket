import { NextRequest } from "next/server";
import { requireAccess, siteScope, assertSiteAllowed, rbacMode } from "@/lib/rbac/policy";
import { openShiftOf } from "@/domain/shifts";
import { prisma } from "@/lib/db";
import { createOrder } from "@/domain/orders";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";
import { rateKey, rateLimit } from "@/lib/rate-limit";

export async function GET(req: NextRequest) {
  const { actor, error, access } = await requireAccess(req, ["admin", "cashier", "agent", "customer"], "order.view");
  if (error) return error;
  const siteIds = await siteScope(req, actor!, access, "Order");
  // RBAC-2 IDOR: agent/customer thiếu liên kết -> phạm vi rỗng, không xem mọi đơn.
  const where =
    actor!.role === "agent"
      ? { agentId: actor!.agentId ?? "__none__" }
      : actor!.role === "customer"
        ? { customerId: actor!.customerId ?? "__none__" }
        : siteIds
          ? { siteId: { in: siteIds } }
          : {};
  const items = await prisma.order.findMany({
    where,
    include: { items: { include: { product: true } }, tickets: true, payments: true, customer: true, agent: true },
    orderBy: { createdAt: "desc" },
    take: 80,
  });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(rateKey(req, "order"));
  if (!limited.ok) return fail("Quá tải đặt vé", 429);
  const { actor, error, access } = await requireAccess(req, ["admin", "cashier", "agent", "customer"], "order.create");
  if (error) return error;
  const body = await readJson(req);
  const items = Array.isArray(body.items)
    ? (body.items as { productId: string; qty: number }[])
    : [];
  // RBAC-2 IDOR: kênh/giá và chủ đơn suy từ actor, không tin body.
  // Khách chỉ mua web cho chính mình; đại lý chỉ kênh agent của mình;
  // thu ngân chỉ POS/kiosk và không gắn agentId để lấy chiết khấu đại lý.
  const requestedChannel = String(body.channel || "");
  const allowedChannels: Record<string, string[]> = {
    customer: ["web"],
    agent: ["agent"],
    cashier: ["pos", "kiosk"],
    admin: ["web", "pos", "kiosk", "agent"],
  };
  const channels = allowedChannels[actor!.role] ?? ["pos", "kiosk", "web"];
  const channel = requestedChannel || channels[0];
  if (!channels.includes(channel)) return fail(`Kênh ${channel} không thuộc quyền của tài khoản`, 403);
  if (actor!.role === "customer" && !actor!.customerId) return fail("Tài khoản khách chưa liên kết hồ sơ khách hàng", 403);
  if (actor!.role === "agent" && !actor!.agentId) return fail("Tài khoản đại lý chưa liên kết đại lý", 403);
  const customerId =
    actor!.role === "customer"
      ? actor!.customerId
      : body.customerId
        ? String(body.customerId)
        : actor!.customerId;
  const agentId =
    actor!.role === "agent"
      ? actor!.agentId
      : actor!.role === "admin" && body.agentId
        ? String(body.agentId)
        : null;
  const siteId = body.siteId ? String(body.siteId) : actor!.siteId;
  if (siteId && !(await prisma.site.findUnique({ where: { id: siteId }, select: { id: true } }))) {
    return fail("Địa điểm không tồn tại");
  }
  if (customerId && !(await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } }))) {
    return fail("Khách hàng không tồn tại");
  }
  // RBAC-3: nhân viên gắn site chỉ tạo đơn cho site mình (enforce).
  const scopeError = await assertSiteAllowed(req, actor!, access, siteId, "Order");
  if (scopeError) return scopeError;
  // RBAC-3: thu ngân bán POS/kiosk phải có ca mở (enforce chặn, shadow ghi audit).
  let shiftId: string | null = null;
  let counterId: string | null = null;
  if (actor!.role === "cashier" && (channel === "pos" || channel === "kiosk")) {
    const shift = await openShiftOf(actor!.id);
    if (shift) {
      shiftId = shift.id;
      counterId = shift.counterId;
    } else if (rbacMode() === "enforce") {
      return fail("Chưa mở ca thu ngân — mở ca tại quầy trước khi bán vé", 403);
    } else if (rbacMode() === "shadow") {
      await writeAudit({ actor, action: "rbac_shadow_deny", entity: "Shift", entityId: "no-open-shift", ip: clientIp(req), detail: { note: "RBAC-3 shadow: bán POS chưa mở ca" } }).catch(() => undefined);
    }
  }
  const result = await createOrder({
    counterId,
    shiftId,
    actor: actor!,
    channel,
    siteId,
    customerId,
    agentId,
    voucherCode: body.voucherCode ? String(body.voucherCode) : null,
    useDate: String(body.useDate || new Date().toISOString().slice(0, 10)),
    items: items.map((i) => ({ productId: String(i.productId), qty: Number(i.qty || 1) })),
    note: body.note ? String(body.note) : undefined,
  });
  if (!result.ok) return fail(result.error);
  await writeAudit({
    actor,
    action: "create",
    entity: "Order",
    entityId: result.order.id,
    ip: clientIp(req),
    detail: { code: result.order.code, total: result.order.total },
  });
  return ok({ ok: true, order: result.order });
}
