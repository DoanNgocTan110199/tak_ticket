import { NextRequest } from "next/server";
import { requireAccess, rbacMode } from "@/lib/rbac/policy";
import { matchBankTransactionToOrder } from "@/domain/payments";
import { makerCheckerGate } from "@/domain/approvals";
import { prisma } from "@/lib/db";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** action=match {orderCode, reason} — khớp tay (trên ngưỡng duyệt 2 bước); action=ignore {note} — bỏ qua. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier"], "approval.request");
  if (error) return error;
  const { id } = await ctx.params;
  const body = await readJson(req);
  const action = String(body.action || "");

  if (action === "match") {
    const orderCode = String(body.orderCode || "").trim();
    if (!orderCode) return fail("Nhập mã đơn cần khớp");
    const reason = String(body.reason || body.note || "").trim();
    if (rbacMode() === "enforce" && reason.length < 3) return fail("Lý do khớp tay bắt buộc (tối thiểu 3 ký tự)");
    const txn = await prisma.bankTransaction.findUnique({ where: { id } });
    if (!txn) return fail("Không tìm thấy giao dịch", 404);
    const order = await prisma.order.findUnique({ where: { code: orderCode.toUpperCase() } });
    if (!order) return fail("Không tìm thấy đơn", 404);
    const gate = await makerCheckerGate(actor!, {
      kind: "bank_match",
      amount: txn.amount,
      siteId: order.siteId,
      entityKey: `bankmatch:${id}`,
      summary: `Khớp tay ${txn.amount.toLocaleString("vi-VN")}đ vào đơn ${order.code}`,
      payload: { bankTransactionId: id, orderCode: order.code, reason },
      reason: reason || "Khớp tay giao dịch ngân hàng",
    }, clientIp(req));
    if (gate.action === "approval") {
      return ok({ ok: true, approvalRequired: true, approval: gate.approval, message: "Đã gửi đề xuất khớp tay, chờ quản lý duyệt" }, 202);
    }
    const res = await matchBankTransactionToOrder(id, orderCode);
    if (!res.ok) return fail(res.error);
    await writeAudit({ actor, action: "match_bank_txn", entity: "BankTransaction", entityId: id, ip: clientIp(req), detail: { orderCode } });
    return ok({ ok: true, orderId: res.orderId });
  }

  if (action === "ignore") {
    const note = String(body.note || "").trim();
    if (note.length < 3) return fail("Ghi chú lý do bỏ qua");
    const upd = await prisma.bankTransaction.updateMany({
      where: { id, status: { not: "matched" } },
      data: { status: "ignored", note },
    });
    if (!upd.count) return fail("Không bỏ qua được giao dịch đã khớp");
    await writeAudit({ actor, action: "ignore_bank_txn", entity: "BankTransaction", entityId: id, ip: clientIp(req), detail: { note } });
    return ok({ ok: true });
  }

  return fail("action không hợp lệ");
}
