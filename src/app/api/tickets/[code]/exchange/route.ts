import { NextRequest } from "next/server";
import { requireAccess, rbacMode } from "@/lib/rbac/policy";
import { exchangeTicket } from "@/domain/exceptions";
import { makerCheckerGate, ticketApprovalPreview } from "@/domain/approvals";
import { prisma } from "@/lib/db";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier"], "approval.request");
  if (error) return error;
  const { code } = await ctx.params;
  const body = await readJson(req);
  const newProductId = String(body.newProductId || "");
  if (!newProductId) return fail("newProductId bắt buộc");
  const reason = body.reason ? String(body.reason).trim() : "";
  if (rbacMode() === "enforce" && reason.length < 3) return fail("Lý do đổi vé bắt buộc (tối thiểu 3 ký tự)");
  const preview = await ticketApprovalPreview(code);
  if (!preview) return fail("Không tìm thấy vé cũ", 404);
  const product = await prisma.ticketProduct.findUnique({ where: { id: newProductId } });
  if (!product || !product.active) return fail("Sản phẩm mới không hợp lệ");
  const extra = product.price - preview.ticket.product.price;
  const gate = await makerCheckerGate(actor!, {
    kind: "ticket_exchange",
    amount: Math.abs(extra),
    siteId: preview.siteId,
    entityKey: `exchange:${code.toUpperCase()}`,
    summary: `Đổi vé ${code.toUpperCase()} sang ${product.name} — chênh ${extra.toLocaleString("vi-VN")}đ`,
    payload: { ticketCode: code.toUpperCase(), newProductId, reason },
    reason: reason || "Đổi vé",
  }, clientIp(req));
  if (gate.action === "approval") {
    return ok({ ok: true, approvalRequired: true, approval: gate.approval, message: "Đã gửi đề xuất đổi vé, chờ quản lý duyệt" }, 202);
  }
  const result = await exchangeTicket({ oldCode: code, newProductId });
  if (!result.ok) return fail(result.error);
  await writeAudit({ actor, action: "exchange", entity: "Ticket", entityId: code, ip: clientIp(req) });
  return ok({ ok: true, extra: result.extra, newTicket: result.newTicket });
}
