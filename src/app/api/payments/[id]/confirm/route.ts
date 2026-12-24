import { NextRequest } from "next/server";
import { requireRoles } from "@/lib/api-auth";
import { requirePermission } from "@/lib/rbac/policy";
import { confirmPayment, paymentStatus } from "@/domain/payments";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** Xác nhận thủ công khi đã kiểm tra sao kê nhưng webhook không về (bắt buộc ghi chú). */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { actor, error } = await requireRoles(req, ["admin", "cashier"]);
  if (error) return error;
  // RBAC-1 shadow: ghi log lệch quyền mới, chưa chặn (enforce ở RBAC-2)
  const rbac = await requirePermission(req, "payment.confirm_manual");
  if (rbac.error) return rbac.error;
  const { id } = await ctx.params;
  const body = await readJson(req);
  const note = String(body.note || "").trim();
  if (note.length < 5) return fail("Ghi chú lý do xác nhận (tối thiểu 5 ký tự)");
  const res = await confirmPayment({ paymentId: id, by: "manual", note, allowExpired: true });
  if (!res.ok) return fail(res.error);
  await writeAudit({ actor, action: "confirm_payment", entity: "Payment", entityId: id, ip: clientIp(req), detail: { note } });
  return ok({ ok: true, payment: await paymentStatus(id) });
}
