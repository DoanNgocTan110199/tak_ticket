import { NextRequest } from "next/server";
import { requireRoles } from "@/lib/api-auth";
import { requirePermission } from "@/lib/rbac/policy";
import { cancelOrder } from "@/domain/orders";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { actor, error } = await requireRoles(req, ["admin", "cashier"]);
  if (error) return error;
  // RBAC-1 shadow: ghi log lệch quyền mới, chưa chặn (enforce ở RBAC-2)
  const rbac = await requirePermission(req, "order.cancel");
  if (rbac.error) return rbac.error;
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
