import { NextRequest } from "next/server";
import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { forbidden } from "@/lib/api-auth";
import { requireAccess } from "@/lib/rbac/policy";
import { fail, ok } from "@/lib/json";

export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier", "operator", "agent", "customer", "tech"], "ticket.view");
  if (error) return error;
  const { code } = await ctx.params;
  const ticket = await prisma.ticket.findUnique({
    where: { ticketCode: code.toUpperCase() },
    include: { order: { select: { agentId: true } } },
  });
  if (ticket && actor!.role === "customer" && ticket.customerId !== actor!.customerId) return forbidden();
  if (ticket && actor!.role === "agent" && ticket.order.agentId !== actor!.agentId) return forbidden();
  if (!ticket) return fail("Không tìm thấy vé", 404);
  const dataUrl = await QRCode.toDataURL(ticket.ticketCode, { margin: 1, width: 280 });
  return ok({ ok: true, ticketCode: ticket.ticketCode, qr: dataUrl, status: ticket.status });
}
