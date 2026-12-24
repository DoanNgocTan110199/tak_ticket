import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { createOrder } from "@/domain/orders";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";
import { rateKey, rateLimit } from "@/lib/rate-limit";

export async function GET(req: NextRequest) {
  const { actor, error } = await requireRoles(req, ["admin", "cashier", "agent", "customer"]);
  if (error) return error;
  const where =
    actor!.role === "agent" && actor!.agentId
      ? { agentId: actor!.agentId }
      : actor!.role === "customer" && actor!.customerId
        ? { customerId: actor!.customerId }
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
  const { actor, error } = await requireRoles(req, ["admin", "cashier", "agent", "customer"]);
  if (error) return error;
  const body = await readJson(req);
  const items = Array.isArray(body.items)
    ? (body.items as { productId: string; qty: number }[])
    : [];
  const channel =
    String(body.channel || "") ||
    (actor!.role === "agent" ? "agent" : actor!.role === "customer" ? "web" : "pos");
  const result = await createOrder({
    actor: actor!,
    channel,
    siteId: body.siteId ? String(body.siteId) : actor!.siteId,
    customerId: body.customerId ? String(body.customerId) : actor!.customerId,
    agentId: body.agentId ? String(body.agentId) : actor!.agentId,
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
