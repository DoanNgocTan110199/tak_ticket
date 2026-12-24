import { NextRequest } from "next/server";
import { forbidden } from "@/lib/api-auth";
import { requireAccess } from "@/lib/rbac/policy";
import { canAccessOrder } from "@/lib/order-access";
import { paymentStatus } from "@/domain/payments";
import { fail, ok } from "@/lib/json";

/** Thu ngân / kiosk / khách hỏi trạng thái phiên chờ chuyển khoản. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier", "agent", "customer"], "order.view");
  if (error) return error;
  const { id } = await ctx.params;
  const status = await paymentStatus(id);
  if (!status) return fail("Không tìm thấy giao dịch", 404);
  if (!canAccessOrder(actor!, status.order)) return forbidden();
  return ok({ ok: true, payment: status });
}
