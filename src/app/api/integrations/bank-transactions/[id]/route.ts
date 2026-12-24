import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { matchBankTransactionToOrder } from "@/domain/payments";
import { prisma } from "@/lib/db";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** action=match {orderCode} — gán giao dịch chưa khớp vào đơn; action=ignore {note} — bỏ qua (không phải tiền bán vé). */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier"], "bank.match");
  if (error) return error;
  const { id } = await ctx.params;
  const body = await readJson(req);
  const action = String(body.action || "");

  if (action === "match") {
    const orderCode = String(body.orderCode || "").trim();
    if (!orderCode) return fail("Nhập mã đơn cần khớp");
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
