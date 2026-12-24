import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { forbidden } from "@/lib/api-auth";
import { canAccessOrder } from "@/lib/order-access";
import { payOrder } from "@/domain/orders";
import { paymentConfig } from "@/integrations/bank-webhook";
import { prisma } from "@/lib/db";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** Khách / đại lý không được tự đánh dấu "đã thu tiền mặt". */
async function allowedMethods(role: string) {
  const simulated = (await paymentConfig()).simulateAllowed ? ["simulated"] : [];
  if (role === "customer") return ["vietqr", "qr", ...simulated];
  if (role === "agent") return ["vietqr", "qr", "agent_credit", ...simulated];
  return ["cash", "pos", "vietqr", "qr", "agent_credit", ...simulated];
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier", "agent", "customer"], "order.create");
  if (error) return error;
  const { id } = await ctx.params;
  const body = await readJson(req);
  const method = String(body.method || "cash");
  if (!(await allowedMethods(actor!.role)).includes(method)) return forbidden(`Không được dùng phương thức ${method}`);
  // RBAC-2: thu tiền mặt/POS tại quầy cần quyền payment.collect (enforce);
  // khách/đại lý tự thanh toán QR/hạn mức của mình không qua cổng này.
  if (method === "cash" || method === "pos") {
    const collect = await requireAccess(req, ["admin", "cashier"], "payment.collect");
    if (collect.error) return collect.error;
  }
  const order = await prisma.order.findUnique({ where: { id }, select: { customerId: true, agentId: true } });
  if (!order) return fail("Không tìm thấy đơn", 404);
  if (!canAccessOrder(actor!, order)) return forbidden();

  const result = await payOrder({
    orderId: id,
    method,
    simulateFail: body.simulateFail === true || body.simulateFail === "true",
  });
  if (!result.ok) return fail(result.error);
  const pending = "pending" in result && result.pending;
  await writeAudit({
    actor,
    action: pending ? "start_payment" : "pay",
    entity: "Order",
    entityId: id,
    ip: clientIp(req),
    detail: { method },
  });
  return ok({
    ok: true,
    pending: !!pending,
    order: result.order,
    payment: "payment" in result ? result.payment : null,
    qr: "qr" in result ? result.qr : null,
  });
}
