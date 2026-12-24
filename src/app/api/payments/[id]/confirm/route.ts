import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { confirmPayment, paymentStatus } from "@/domain/payments";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** Xác nhận thủ công khi đã kiểm tra sao kê nhưng webhook không về (bắt buộc ghi chú). */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier"], "payment.confirm_manual");
  if (error) return error;
  const { id } = await ctx.params;
  const body = await readJson(req);
  const note = String(body.note || "").trim();
  if (note.length < 5) return fail("Ghi chú lý do xác nhận (tối thiểu 5 ký tự)");
  const res = await confirmPayment({ paymentId: id, by: "manual", note, allowExpired: true });
  if (!res.ok) return fail(res.error);
  await writeAudit({ actor, action: "confirm_payment", entity: "Payment", entityId: id, ip: clientIp(req), detail: { note } });
  return ok({ ok: true, payment: await paymentStatus(id) });
}
