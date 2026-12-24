import { NextRequest } from "next/server";
import { requireAccess, rbacMode } from "@/lib/rbac/policy";
import { refundTicket } from "@/domain/exceptions";
import { makerCheckerGate, ticketApprovalPreview } from "@/domain/approvals";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier"], "approval.request");
  if (error) return error;
  const { code } = await ctx.params;
  const body = await readJson(req);
  const reason = body.reason ? String(body.reason).trim() : "";
  if (rbacMode() === "enforce" && reason.length < 3) return fail("Lý do hoàn vé bắt buộc (tối thiểu 3 ký tự)");
  const preview = await ticketApprovalPreview(code);
  if (!preview) return fail("Không tìm thấy vé", 404);
  const gate = await makerCheckerGate(actor!, {
    kind: "ticket_refund",
    amount: preview.refundAmount,
    siteId: preview.siteId,
    entityKey: `refund:${code.toUpperCase()}`,
    summary: `Hoàn vé ${code.toUpperCase()} — ${preview.refundAmount.toLocaleString("vi-VN")}đ`,
    payload: { ticketCode: code.toUpperCase(), reason },
    reason: reason || "Hoàn vé",
  }, clientIp(req));
  if (gate.action === "approval") {
    return ok({ ok: true, approvalRequired: true, approval: gate.approval, message: "Đã gửi đề xuất hoàn vé, chờ quản lý duyệt" }, 202);
  }
  const result = await refundTicket({ ticketCode: code, reason: reason || undefined, actorId: actor!.id });
  if (!result.ok) return fail(result.error);
  await writeAudit({ actor, action: "refund", entity: "Ticket", entityId: code, ip: clientIp(req) });
  return ok({ ok: true, refund: result.refund });
}
