import { prisma } from "@/lib/db";
import { ticketCode } from "@/lib/ids";
import { enqueueRefund } from "@/domain/integration-jobs";

export async function refundTicket(input: { ticketCode: string; reason?: string; actorId?: string }) {
  const ticket = await prisma.ticket.findUnique({
    where: { ticketCode: input.ticketCode.toUpperCase() },
    include: { order: { include: { payments: true } } },
  });
  if (!ticket) return { ok: false as const, error: "Không tìm thấy vé" };
  if (ticket.usedCount > 0) return { ok: false as const, error: "Vé đã sử dụng, không hoàn" };
  if (ticket.status === "cancelled" || ticket.status === "exchanged") {
    return { ok: false as const, error: "Vé không còn hiệu lực để hoàn" };
  }

  const amount = Math.round(
    ticket.order.total / Math.max(1, await prisma.ticket.count({ where: { orderId: ticket.orderId } })),
  );

  await prisma.ticket.update({ where: { id: ticket.id }, data: { status: "cancelled" } });
  const refund = await prisma.refundRequest.create({
    data: {
      orderId: ticket.orderId,
      ticketId: ticket.id,
      status: "approved",
      amount,
      reason: input.reason ?? "refund",
      decidedBy: input.actorId ?? null,
      decidedAt: new Date(),
    },
  });
  const successPay = ticket.order.payments.find((p) => p.status === "success");
  if (successPay) {
    await prisma.payment.create({
      data: {
        orderId: ticket.orderId,
        method: successPay.method,
        status: "refunded",
        amount,
        providerRef: `refund_${ticket.ticketCode}`,
        paidAt: new Date(),
      },
    });
  }
  if (ticket.order.agentId && successPay?.method === "agent_credit") {
    await prisma.agent.update({
      where: { id: ticket.order.agentId },
      data: { creditUsed: { decrement: amount } },
    });
  }
  if (successPay) {
    await enqueueRefund(refund.id, ticket.orderId, input.reason || `Hoàn vé ${ticket.ticketCode}`).catch((e) =>
      console.error("[integration] enqueue refund", e),
    );
  }

  const remaining = await prisma.ticket.count({
    where: { orderId: ticket.orderId, status: { in: ["issued", "partial"] } },
  });
  if (remaining === 0) {
    await prisma.order.update({ where: { id: ticket.orderId }, data: { status: "refunded" } });
  }

  return { ok: true as const, refund };
}

export async function exchangeTicket(input: { oldCode: string; newProductId: string }) {
  const old = await prisma.ticket.findUnique({
    where: { ticketCode: input.oldCode.toUpperCase() },
    include: { product: true, order: true },
  });
  if (!old) return { ok: false as const, error: "Không tìm thấy vé cũ" };
  if (old.usedCount > 0) return { ok: false as const, error: "Vé đã dùng một phần, không đổi" };
  if (!["issued"].includes(old.status)) return { ok: false as const, error: "Vé không đổi được" };

  const product = await prisma.ticketProduct.findUnique({ where: { id: input.newProductId } });
  if (!product || !product.active) return { ok: false as const, error: "Sản phẩm mới không hợp lệ" };

  const extra = product.price - old.product.price;
  await prisma.ticket.update({ where: { id: old.id }, data: { status: "exchanged" } });

  const now = new Date();
  const validTo = new Date(now);
  validTo.setDate(validTo.getDate() + product.validDays);
  const neu = await prisma.ticket.create({
    data: {
      ticketCode: ticketCode(),
      orderId: old.orderId,
      productId: product.id,
      customerId: old.customerId,
      status: "issued",
      validFrom: now,
      validTo,
      maxUses: product.maxUses,
      allowReentry: product.allowReentry,
      qrPayload: "",
    },
  });
  await prisma.ticket.update({ where: { id: neu.id }, data: { qrPayload: neu.ticketCode } });
  const exchange = await prisma.exchange.create({
    data: {
      oldTicketId: old.id,
      newTicketId: neu.id,
      extraAmount: extra,
      status: extra > 0 ? "collect" : extra < 0 ? "refund_diff" : "done",
    },
  });
  if (extra !== 0) {
    await prisma.payment.create({
      data: {
        orderId: old.orderId,
        method: extra > 0 ? "cash" : "cash",
        status: extra > 0 ? "success" : "refunded",
        amount: Math.abs(extra),
        providerRef: `exchange_${old.ticketCode}`,
        paidAt: new Date(),
      },
    });
  }
  return { ok: true as const, extra, oldTicket: old.ticketCode, newTicket: neu, exchange };
}
