import { NextRequest } from "next/server";
import { forbidden } from "@/lib/api-auth";
import { requireAccess } from "@/lib/rbac/policy";
import { canAccessOrder } from "@/lib/order-access";
import { ingestBankTransaction, paymentStatus } from "@/domain/payments";
import { paymentConfig } from "@/integrations/bank-webhook";
import { prisma } from "@/lib/db";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/**
 * Giả lập ngân hàng báo "tiền vào" đúng nội dung CK (chạy qua đúng luồng webhook).
 * Chỉ bật khi PAYMENT_SIMULATE=true (môi trường demo / chưa có tài khoản SePay, Casso).
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier", "agent", "customer"], "order.view");
  if (error) return error;
  const cfg = await paymentConfig();
  if (!cfg.simulateAllowed) return forbidden("Giả lập thanh toán đang tắt (Tham số hệ thống › Thanh toán)");
  const { id } = await ctx.params;
  const p = await prisma.payment.findUnique({ where: { id }, include: { order: true } });
  if (!p || !p.transferContent) return fail("Không tìm thấy phiên chuyển khoản", 404);
  if (!canAccessOrder(actor!, p.order)) return forbidden();

  const body = await readJson(req);
  const amount = body.amount != null ? Number(body.amount) : p.amount;
  const res = await ingestBankTransaction({
    provider: "simulate",
    externalId: `sim-${p.id}-${Date.now()}`,
    amount,
    content: `MBVCB.123456.${p.transferContent}.CT tu 0123456789 NGUYEN VAN A`,
    accountNo: cfg.accountNo,
    transactedAt: new Date(),
  });
  await writeAudit({ actor, action: "simulate_transfer", entity: "Payment", entityId: id, ip: clientIp(req), detail: { amount } });
  if (!res.ok) return fail(res.error);
  return ok({ ok: true, result: res, payment: await paymentStatus(id) });
}
