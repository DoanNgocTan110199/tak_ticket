import { prisma } from "@/lib/db";
import { applyVoucher, effectivePrice } from "@/domain/pricing";
import { consumeHoldsForOrder, releaseHoldsForOrder, reserveCapacity } from "@/domain/inventory";
import { claimVoucherUse, releaseVoucherForOrder } from "@/domain/voucher";
import { notifyTicketsIssued } from "@/domain/notify";
import { issueInvoice } from "@/domain/invoice";
import { enqueueOrderIssued, enqueueRefund } from "@/domain/integration-jobs";
import { startVietQrPayment } from "@/domain/payments";
import { orderCode, ticketCode } from "@/lib/ids";
import type { SessionUser } from "@/lib/session";

function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export async function createOrder(input: {
  actor: SessionUser;
  channel: string;
  siteId?: string | null;
  customerId?: string | null;
  agentId?: string | null;
  voucherCode?: string | null;
  useDate: string;
  items: { productId: string; qty: number }[];
  note?: string;
  counterId?: string | null;
  shiftId?: string | null;
}) {
  if (!input.items.length) return { ok: false as const, error: "Chưa chọn vé" };

  let agentId = input.agentId ?? input.actor.agentId;
  if (input.actor.role === "agent") agentId = input.actor.agentId;
  const agent = agentId ? await prisma.agent.findUnique({ where: { id: agentId } }) : null;
  if (input.channel === "agent" || input.actor.role === "agent") {
    if (!agent || agent.status !== "approved") {
      return { ok: false as const, error: "Đại lý chưa được duyệt" };
    }
  }

  const products = await prisma.ticketProduct.findMany({
    where: { id: { in: input.items.map((i) => i.productId) } },
    include: { prices: true },
  });
  const byId = new Map(products.map((p) => [p.id, p]));

  let subtotal = 0;
  const lines: { productId: string; qty: number; unitPrice: number; amount: number }[] = [];
  for (const item of input.items) {
    const product = byId.get(item.productId);
    if (!product || !product.active) return { ok: false as const, error: "Sản phẩm không hợp lệ" };
    if (item.qty < 1) return { ok: false as const, error: "Số lượng không hợp lệ" };
    const unit = effectivePrice(product, product.prices, input.channel);
    const amount = unit * item.qty;
    subtotal += amount;
    lines.push({ productId: product.id, qty: item.qty, unitPrice: unit, amount });
  }

  if (agent?.discountPercent) {
    subtotal = Math.round(subtotal * (100 - agent.discountPercent) / 100);
    for (const line of lines) {
      line.unitPrice = Math.round(line.unitPrice * (100 - agent.discountPercent) / 100);
      line.amount = line.unitPrice * line.qty;
    }
    subtotal = lines.reduce((s, l) => s + l.amount, 0);
  }

  const voucher = input.voucherCode
    ? await prisma.voucher.findUnique({ where: { code: input.voucherCode.trim().toUpperCase() } })
    : null;
  if (input.voucherCode && !voucher) return { ok: false as const, error: "Voucher không tồn tại" };
  const discount = applyVoucher(subtotal, voucher);
  const total = Math.max(0, subtotal - discount);

  if (agent && agent.status === "approved") {
    // credit checked at pay time for agent_credit
  }

  const code = orderCode();
  const order = await prisma.order.create({
    data: {
      code,
      siteId: input.siteId ?? input.actor.siteId,
      channel: input.channel,
      status: "draft",
      customerId: input.customerId ?? input.actor.customerId,
      agentId: agent?.id ?? null,
      cashierId: input.actor.role === "cashier" || input.actor.role === "admin" ? input.actor.id : null,
      counterId: input.counterId ?? null,
      shiftId: input.shiftId ?? null,
      voucherCode: voucher?.code ?? null,
      subtotal,
      discount,
      total,
      useDate: input.useDate,
      note: input.note ?? null,
      items: { create: lines },
    },
    include: { items: true },
  });

  // Giành lượt voucher ngay khi tạo đơn (UPDATE có điều kiện, nguyên tử):
  // voucher còn 1 lượt mà hai đơn cùng lúc thì chỉ một đơn được giảm giá,
  // đơn thua bị từ chối rõ ràng thay vì âm thầm tính giá gốc hoặc giảm hai lần.
  // Đơn huỷ/hết hạn trước khi phát hành sẽ nhả lượt (releaseVoucherForOrder).
  if (voucher && discount > 0) {
    const claimed = await claimVoucherUse(voucher.code);
    if (!claimed) {
      await prisma.order.update({
        where: { id: order.id },
        data: { status: "cancelled", voucherCode: null, discount: 0, total: subtotal, note: "Voucher đã hết lượt" },
      });
      return { ok: false as const, error: "Voucher đã hết lượt sử dụng" };
    }
    await prisma.order.update({ where: { id: order.id }, data: { voucherClaimed: true } });
  }

  for (const line of lines) {
    const product = byId.get(line.productId)!;
    const reserved = await reserveCapacity({
      productId: product.id,
      useDate: input.useDate,
      qty: line.qty,
      capacity: product.capacityPerSlot,
      orderId: order.id,
    });
    if (!reserved.ok) {
      await prisma.order.update({ where: { id: order.id }, data: { status: "cancelled" } });
      await releaseHoldsForOrder(order.id);
      await releaseVoucherForOrder(order.id);
      return { ok: false as const, error: reserved.error };
    }
  }

  const pending = await prisma.order.update({
    where: { id: order.id },
    data: { status: "pending_payment" },
    include: { items: { include: { product: true } }, customer: true, agent: true },
  });
  return { ok: true as const, order: pending };
}

export async function payOrder(input: {
  orderId: string;
  method: string;
  simulateFail?: boolean;
}) {
  const order = await prisma.order.findUnique({
    where: { id: input.orderId },
    include: { items: { include: { product: true } }, customer: true, agent: true, payments: true, tickets: true },
  });
  if (!order) return { ok: false as const, error: "Không tìm thấy đơn" };
  if (order.status === "issued") return { ok: true as const, order };
  if (order.status === "paid" || order.status === "issuing" || order.payments.some((p) => p.status === "success")) {
    return finalizePaidOrder(order.id);
  }
  if (order.status !== "pending_payment" && order.status !== "draft") {
    return { ok: false as const, error: `Đơn không thể thanh toán (${order.status})` };
  }

  const method = input.method === "qr" ? "vietqr" : input.method;
  if (method === "vietqr" && order.total > 0 && !input.simulateFail) {
    const started = await startVietQrPayment(order.id);
    if (!started.ok) return started;
    return { ok: true as const, pending: true as const, order, payment: started.payment, qr: started.qr };
  }

  if (input.simulateFail) {
    await prisma.payment.create({
      data: {
        orderId: order.id,
        method: input.method,
        status: "failed",
        amount: order.total,
      },
    });
    return { ok: false as const, error: "Thanh toán thất bại" };
  }

  if (input.method === "agent_credit" && (!order.agent || order.agent.status !== "approved")) {
    return { ok: false as const, error: "Không dùng được công nợ đại lý" };
  }

  // Một transaction cho cả ba việc: giành quyền thanh toán đơn (chống hai lần
  // thu cùng một đơn), trừ hạn mức đại lý bằng UPDATE có điều kiện
  // creditUsed + total <= creditLimit (nguyên tử, hai đơn đồng thời không
  // vượt hạn mức), và ghi Payment success. Bất kỳ bước nào thất bại thì
  // rollback toàn bộ: không trừ hạn mức, không ghi thanh toán, không phát hành.
  let payment;
  try {
    payment = await prisma.$transaction(async (tx) => {
      const claimed = await tx.order.updateMany({
        where: { id: order.id, status: { in: ["pending_payment", "draft"] } },
        data: { status: "paid" },
      });
      if (!claimed.count) throw new Error("ORDER_ALREADY_PAYING");
      if (input.method === "agent_credit") {
        const deducted = await tx.$executeRaw`
          UPDATE "Agent"
          SET "creditUsed" = "creditUsed" + ${order.total}
          WHERE "id" = ${order.agent!.id}
            AND "status" = 'approved'
            AND "creditUsed" + ${order.total} <= "creditLimit"`;
        if (deducted !== 1) throw new Error("AGENT_CREDIT_LIMIT");
      }
      return tx.payment.create({
        data: {
          orderId: order.id,
          method,
          status: "success",
          amount: order.total,
          providerRef: `pay_${Date.now()}`,
          confirmedBy: method === "simulated" ? "simulate" : "manual",
          paidAt: new Date(),
        },
      });
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "AGENT_CREDIT_LIMIT") return { ok: false as const, error: "Đại lý vượt hạn mức công nợ" };
    if (msg === "ORDER_ALREADY_PAYING") return { ok: false as const, error: "Đơn đang được thanh toán, thử lại sau" };
    throw e;
  }

  const issued = await finalizePaidOrder(order.id);
  if (!issued.ok) return issued;
  return { ok: true as const, order: issued.order, payment };
}

const fullOrder = (id: string) =>
  prisma.order.findUniqueOrThrow({
    where: { id },
    include: { items: { include: { product: true } }, tickets: true, payments: true, customer: true, invoices: true },
  });

/**
 * Đơn đã có thanh toán thành công → chuyển paid, chốt tồn, phát hành vé. Gọi lặp an toàn.
 * Lượt voucher đã được giành lúc tạo đơn (voucherClaimed); đơn cũ tạo trước
 * thay đổi này (voucherClaimed = false mà có giảm giá) thì giành tại đây bằng
 * UPDATE có điều kiện, giành không được thì không phát hành để xử lý tay.
 */
export async function finalizePaidOrder(orderId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) return { ok: false as const, error: "Không tìm thấy đơn" };
  if (order.status === "pending_payment" || order.status === "draft") {
    await prisma.order.updateMany({ where: { id: orderId, status: order.status }, data: { status: "paid" } });
  }
  const fresh = await prisma.order.findUnique({ where: { id: orderId } });
  if (!fresh) return { ok: false as const, error: "Không tìm thấy đơn" };
  if (fresh.status === "paid" || fresh.status === "issuing") {
    if (fresh.voucherCode && fresh.discount > 0 && !fresh.voucherClaimed) {
      const claimed = await claimVoucherUse(fresh.voucherCode);
      if (!claimed) {
        return { ok: false as const, error: "Voucher đã hết lượt sử dụng — cần xử lý thủ công trước khi phát hành" };
      }
      await prisma.order.update({ where: { id: orderId }, data: { voucherClaimed: true } });
    }
    await consumeHoldsForOrder(orderId);
    await prisma.payment.updateMany({
      where: { orderId, status: "pending" },
      data: { status: "failed", note: "Đơn đã thanh toán bằng phương thức khác" },
    });
  }
  return issueTickets(orderId);
}

export async function issueTickets(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: { include: { product: true } }, customer: true, tickets: true },
  });
  if (!order) return { ok: false as const, error: "Không tìm thấy đơn" };
  if (order.status === "issued" || order.tickets.length) return { ok: true as const, order: await fullOrder(order.id) };
  if (order.status !== "paid" && order.status !== "issuing") {
    return { ok: false as const, error: "Chưa đủ điều kiện phát hành" };
  }

  // Webhook ngân hàng và màn hình thu ngân có thể gọi đồng thời: chỉ một bên được phát hành.
  const claim = await prisma.order.updateMany({
    where: {
      id: order.id,
      OR: [{ status: "paid" }, { status: "issuing", updatedAt: { lt: new Date(Date.now() - 120_000) } }],
    },
    data: { status: "issuing" },
  });
  if (!claim.count) return { ok: true as const, order: await fullOrder(order.id) };

  const use = order.useDate ? new Date(`${order.useDate}T00:00:00`) : new Date();
  const rows = order.items.flatMap((item) =>
    Array.from({ length: item.qty }, () => {
      const code = ticketCode();
      return {
        ticketCode: code,
        orderId: order.id,
        productId: item.productId,
        customerId: order.customerId,
        status: "issued",
        validFrom: use,
        validTo: addDays(use, Math.max(0, item.product.validDays - 1) + 1),
        maxUses: item.product.maxUses,
        allowReentry: item.product.allowReentry,
        qrPayload: code,
      };
    }),
  );
  await prisma.$transaction([
    ...rows.map((data) => prisma.ticket.create({ data })),
    prisma.order.update({ where: { id: order.id }, data: { status: "issued" } }),
  ]);

  await issueInvoice(order.id, { name: order.customer?.name, email: order.customer?.email });
  await enqueueOrderIssued(order.id).catch((e) => console.error("[integration] enqueue", e));
  await notifyTicketsIssued({
    toEmail: order.customer?.email,
    toPhone: order.customer?.phone,
    orderCode: order.code,
    ticketCodes: rows.map((t) => t.ticketCode),
  });

  return { ok: true as const, order: await fullOrder(order.id) };
}

/** Huỷ đơn. Đơn đã thu tiền → tạo yêu cầu hoàn (approved), ghi nhận hoàn tiền và chứng từ hoàn sang MISA. */
export async function cancelOrder(
  orderId: string,
  opts: { actorId?: string; reason?: string; onlyUnpaid?: boolean } = {},
) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { tickets: true, payments: true } });
  if (!order) return { ok: false as const, error: "Không tìm thấy đơn" };
  if (opts.onlyUnpaid && (order.status !== "pending_payment" || order.payments.some((p) => p.status === "success"))) {
    return { ok: false as const, error: "Đơn đã nhận tiền — không huỷ, kiểm tra lại trạng thái đơn" };
  }
  if (order.status === "cancelled" || order.status === "refunded") return { ok: false as const, error: "Đơn đã huỷ/hoàn" };
  if (order.status === "issuing") return { ok: false as const, error: "Đơn đang phát hành vé, thử lại sau" };
  if (order.tickets.some((t) => t.usedCount > 0)) {
    return { ok: false as const, error: "Vé đã sử dụng, không hủy đơn" };
  }

  const sum = (status: string) => order.payments.filter((p) => p.status === status).reduce((s, p) => s + p.amount, 0);
  const refundable = Math.max(0, sum("success") - sum("refunded"));
  const paidBy = order.payments.find((p) => p.status === "success");

  await prisma.ticket.updateMany({
    where: { orderId, status: { in: ["issued", "partial"] } },
    data: { status: "cancelled" },
  });
  await prisma.payment.updateMany({
    where: { orderId, status: "pending" },
    data: { status: "failed", note: "Đơn bị huỷ" },
  });
  await releaseHoldsForOrder(orderId);
  // Chỉ nhả lượt voucher khi đơn chưa thu tiền/chưa phát hành; vé đã phát hành
  // rồi hoàn thì lượt voucher coi như đã dùng.
  if (order.status === "draft" || order.status === "pending_payment") {
    await releaseVoucherForOrder(orderId);
  }

  let refund = null;
  if (refundable > 0 && paidBy) {
    const reason = opts.reason || "Huỷ đơn";
    refund = await prisma.refundRequest.create({
      data: {
        orderId,
        status: "approved",
        amount: refundable,
        reason,
        decidedBy: opts.actorId ?? null,
        decidedAt: new Date(),
      },
    });
    await prisma.payment.create({
      data: {
        orderId,
        method: paidBy.method,
        status: "refunded",
        amount: refundable,
        providerRef: `refund_${order.code}`,
        confirmedBy: "manual",
        paidAt: new Date(),
      },
    });
    if (paidBy.method === "agent_credit" && order.agentId) {
      await prisma.agent.update({ where: { id: order.agentId }, data: { creditUsed: { decrement: refundable } } });
    }
    await enqueueRefund(refund.id, orderId, reason).catch((e) => console.error("[integration] enqueue refund", e));
  }

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: { status: refund ? "refunded" : "cancelled" },
  });
  return { ok: true as const, order: updated, refund };
}
