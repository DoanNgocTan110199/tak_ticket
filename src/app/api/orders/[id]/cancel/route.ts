import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { cancelOrder } from "@/domain/orders";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier"], "order.cancel");
  if (error) return error;
  const { id } = await ctx.params;
  const body = await readJson(req);
  const reason = body.reason ? String(body.reason).slice(0, 300) : undefined;
  const result = await cancelOrder(id, { actorId: actor?.id, reason, onlyUnpaid: body.onlyUnpaid === true });
  if (!result.ok) return fail(result.error);
  await writeAudit({
    actor,
    action: "cancel",
    entity: "Order",
    entityId: id,
    ip: clientIp(req),
    detail: { reason, refund: result.refund?.amount ?? 0 },
  });
  return ok({ ok: true, order: result.order, refund: result.refund });
}
