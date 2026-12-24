import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { confirmPayment, paymentStatus } from "@/domain/payments";
import { makerCheckerGate } from "@/domain/approvals";
import { prisma } from "@/lib/db";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** Xác nhận thủ công khi đã kiểm tra sao kê nhưng webhook không về (bắt buộc ghi chú; trên ngưỡng duyệt 2 bước). */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier"], "approval.request");
  if (error) return error;
  const { id } = await ctx.params;
  const body = await readJson(req);
  const note = String(body.note || "").trim();
  if (note.length < 5) return fail("Ghi chú lý do xác nhận (tối thiểu 5 ký tự)");
  const payment = await prisma.payment.findUnique({ where: { id }, include: { order: true } });
  if (!payment) return fail("Không tìm thấy giao dịch thanh toán", 404);
  const gate = await makerCheckerGate(actor!, {
    kind: "payment_confirm_manual",
    amount: payment.amount,
    siteId: payment.order.siteId,
    entityKey: `confirm:${id}`,
    summary: `Xác nhận thanh toán thủ công đơn ${payment.order.code} — ${payment.amount.toLocaleString("vi-VN")}đ`,
    payload: { paymentId: id, note },
    reason: note,
  }, clientIp(req));
  if (gate.action === "approval") {
    return ok({ ok: true, approvalRequired: true, approval: gate.approval, message: "Đã gửi đề xuất xác nhận thanh toán, chờ quản lý duyệt" }, 202);
  }
  const res = await confirmPayment({ paymentId: id, by: "manual", note, allowExpired: true });
  if (!res.ok) return fail(res.error);
  await writeAudit({ actor, action: "confirm_payment", entity: "Payment", entityId: id, ip: clientIp(req), detail: { note } });
  return ok({ ok: true, payment: await paymentStatus(id) });
}
