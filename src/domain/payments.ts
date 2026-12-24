import { randomBytes } from "crypto";
import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { releaseHoldsForOrder } from "@/domain/inventory";
import { releaseVoucherForOrder } from "@/domain/voucher";
import { finalizePaidOrder } from "@/domain/orders";
import { buildVietQrPayload } from "@/integrations/vietqr";
import {
  extractTransferCodes,
  paymentConfig,
  TRANSFER_PREFIX,
  type IncomingBankTxn,
} from "@/integrations/bank-webhook";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newTransferContent() {
  const bytes = randomBytes(8);
  let s = "";
  for (const b of bytes) s += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return `${TRANSFER_PREFIX}${s}`;
}

export type QrInfo = {
  paymentId: string;
  orderCode: string;
  amount: number;
  content: string;
  bankBin: string;
  bankName: string;
  accountNo: string;
  accountName: string;
  expiresAt: string;
  payload: string;
  dataUrl: string;
  simulateAllowed: boolean;
};

async function qrInfo(p: { id: string; amount: number; transferContent: string | null; expiresAt: Date | null }, orderCode: string): Promise<QrInfo> {
  const cfg = await paymentConfig();
  const content = p.transferContent || "";
  const payload = buildVietQrPayload({ bankBin: cfg.bankBin, accountNo: cfg.accountNo, amount: p.amount, content });
  return {
    paymentId: p.id,
    orderCode,
    amount: p.amount,
    content,
    bankBin: cfg.bankBin,
    bankName: cfg.bankName,
    accountNo: cfg.accountNo,
    accountName: cfg.accountName,
    expiresAt: (p.expiresAt ?? new Date()).toISOString(),
    payload,
    dataUrl: await QRCode.toDataURL(payload, { margin: 1, width: 320, errorCorrectionLevel: "M" }),
    simulateAllowed: cfg.simulateAllowed,
  };
}

/** Tạo (hoặc dùng lại) phiên chờ chuyển khoản VietQR cho đơn. Đơn giữ trạng thái pending_payment. */
export async function startVietQrPayment(orderId: string) {
  await expireDuePayments();
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) return { ok: false as const, error: "Không tìm thấy đơn" };
  if (order.status !== "pending_payment") return { ok: false as const, error: `Đơn không chờ thanh toán (${order.status})` };
  if (order.total <= 0) return { ok: false as const, error: "Đơn 0đ không cần chuyển khoản" };

  const existing = await prisma.payment.findFirst({
    where: { orderId, method: "vietqr", status: "pending", expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  const cfg = await paymentConfig();
  const payment =
    existing ??
    (await prisma.payment.create({
      data: {
        orderId,
        method: "vietqr",
        status: "pending",
        amount: order.total,
        transferContent: newTransferContent(),
        expiresAt: new Date(Date.now() + cfg.ttlMin * 60_000),
      },
    }));
  return { ok: true as const, payment, qr: await qrInfo(payment, order.code) };
}

/** Hết hạn các phiên VietQR quá giờ; đơn không còn phiên nào hợp lệ thì huỷ và nhả tồn. */
export async function expireDuePayments() {
  const due = await prisma.payment.findMany({
    where: { status: "pending", expiresAt: { lt: new Date() } },
    select: { id: true, orderId: true },
  });
  for (const p of due) {
    const upd = await prisma.payment.updateMany({ where: { id: p.id, status: "pending" }, data: { status: "expired" } });
    if (!upd.count) continue;
    const stillPending = await prisma.payment.count({
      where: { orderId: p.orderId, status: { in: ["pending", "success"] } },
    });
    if (stillPending) continue;
    const order = await prisma.order.updateMany({
      where: { id: p.orderId, status: "pending_payment" },
      data: { status: "cancelled", note: "Hết hạn chờ chuyển khoản" },
    });
    if (order.count) {
      await releaseHoldsForOrder(p.orderId);
      await releaseVoucherForOrder(p.orderId);
    }
  }
  return due.length;
}

/**
 * Xác nhận thanh toán rồi phát hành vé. Idempotent: gọi lại khi đã success trả về kết quả cũ.
 * allowExpired chỉ dùng cho xác nhận thủ công (tiền về sau khi phiên hết hạn).
 */
export async function confirmPayment(input: {
  paymentId: string;
  by: "webhook" | "simulate" | "manual";
  providerRef?: string;
  note?: string;
  allowExpired?: boolean;
}) {
  const p = await prisma.payment.findUnique({ where: { id: input.paymentId }, include: { order: { include: { tickets: true } } } });
  if (!p) return { ok: false as const, error: "Không tìm thấy giao dịch thanh toán" };
  if (p.status === "success") {
    const done = await finalizePaidOrder(p.orderId);
    return done.ok ? { ...done, already: true } : done;
  }
  if (p.status === "expired" && !input.allowExpired) return { ok: false as const, error: "Phiên thanh toán đã hết hạn" };
  if (p.status !== "pending" && p.status !== "expired") return { ok: false as const, error: `Không xác nhận được (${p.status})` };

  if (p.order.status === "cancelled") {
    if (!input.allowExpired || p.order.tickets.length) {
      return { ok: false as const, error: "Đơn đã huỷ — cần xử lý thủ công (hoàn tiền hoặc mở lại đơn)" };
    }
    await prisma.order.update({ where: { id: p.orderId }, data: { status: "pending_payment" } });
  }

  const upd = await prisma.payment.updateMany({
    where: { id: p.id, status: p.status },
    data: {
      status: "success",
      paidAt: new Date(),
      confirmedBy: input.by,
      providerRef: input.providerRef ?? p.providerRef,
      note: input.note ?? p.note,
    },
  });
  if (!upd.count) {
    const again = await prisma.payment.findUnique({ where: { id: p.id } });
    if (again?.status !== "success") return { ok: false as const, error: "Trạng thái thanh toán vừa thay đổi, thử lại" };
  }
  const done = await finalizePaidOrder(p.orderId);
  return done;
}

/** Nhận một giao dịch tiền vào từ ngân hàng; chống trùng theo (provider, externalId). */
export async function ingestBankTransaction(txn: IncomingBankTxn) {
  let row;
  try {
    row = await prisma.bankTransaction.create({
      data: {
        provider: txn.provider,
        externalId: txn.externalId,
        accountNo: txn.accountNo ?? null,
        amount: Math.round(txn.amount),
        content: txn.content.slice(0, 500),
        transactedAt: txn.transactedAt,
        status: "unmatched",
        raw: txn.raw ? JSON.stringify(txn.raw).slice(0, 4000) : null,
      },
    });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return { ok: true as const, duplicate: true, status: "duplicate_event" };
    throw e;
  }

  const set = (status: string, note: string | null, paymentId?: string) =>
    prisma.bankTransaction.update({ where: { id: row.id }, data: { status, note, paymentId: paymentId ?? null } });

  const cfg = await paymentConfig();
  if (cfg.configured && txn.accountNo && txn.accountNo !== cfg.accountNo) {
    await set("ignored", `Tài khoản nhận ${txn.accountNo} khác tài khoản cấu hình`);
    return { ok: true as const, status: "ignored", bankTransactionId: row.id };
  }

  let payment = null;
  for (const code of extractTransferCodes(txn.content)) {
    payment = await prisma.payment.findUnique({ where: { transferContent: code }, include: { order: true } });
    if (payment) break;
  }
  if (!payment) {
    await set("unmatched", "Không tìm thấy mã thanh toán trong nội dung CK");
    return { ok: true as const, status: "unmatched", bankTransactionId: row.id };
  }
  if (payment.status === "success") {
    await set("duplicate", "Đơn đã được thanh toán trước đó — khách có thể chuyển 2 lần, cần hoàn tiền", payment.id);
    return { ok: true as const, status: "duplicate", bankTransactionId: row.id };
  }
  if (txn.amount < payment.amount) {
    await set("amount_mismatch", `Thiếu ${payment.amount - txn.amount} đ so với ${payment.amount} đ`, payment.id);
    return { ok: true as const, status: "amount_mismatch", bankTransactionId: row.id };
  }
  if (payment.status !== "pending" || payment.order.status !== "pending_payment") {
    const why =
      payment.order.status === "issued"
        ? "Đơn đã thanh toán bằng phương thức khác — cần hoàn tiền cho khách"
        : "Tiền về sau khi phiên thanh toán hết hạn/huỷ — xác nhận thủ công hoặc hoàn tiền";
    await set("late", why, payment.id);
    return { ok: true as const, status: "late", bankTransactionId: row.id };
  }

  const res = await confirmPayment({
    paymentId: payment.id,
    by: txn.provider === "simulate" ? "simulate" : txn.provider === "manual" ? "manual" : "webhook",
    providerRef: `${txn.provider}:${txn.externalId}`,
  });
  if (!res.ok) {
    await set("unmatched", `Khớp mã nhưng không xác nhận được: ${res.error}`, payment.id);
    return { ok: false as const, error: res.error, bankTransactionId: row.id };
  }
  const over = txn.amount - payment.amount;
  await set("matched", over > 0 ? `Thừa ${over} đ` : null, payment.id);
  return { ok: true as const, status: "matched", bankTransactionId: row.id, orderId: payment.orderId };
}

/** Gán tay một giao dịch ngân hàng chưa khớp vào đơn (thu ngân / kế toán). */
export async function matchBankTransactionToOrder(txnId: string, orderCode: string) {
  const txn = await prisma.bankTransaction.findUnique({ where: { id: txnId } });
  if (!txn) return { ok: false as const, error: "Không tìm thấy giao dịch" };
  if (txn.status === "matched") return { ok: false as const, error: "Giao dịch đã khớp" };
  const order = await prisma.order.findUnique({ where: { code: orderCode.trim().toUpperCase() } });
  if (!order) return { ok: false as const, error: "Không tìm thấy đơn" };
  if (txn.amount < order.total) return { ok: false as const, error: `Số tiền ${txn.amount} đ nhỏ hơn tổng đơn ${order.total} đ` };

  let payment = await prisma.payment.findFirst({
    where: { orderId: order.id, method: "vietqr", status: { in: ["pending", "expired"] } },
    orderBy: { createdAt: "desc" },
  });
  if (!payment) {
    if (order.status !== "pending_payment" && order.status !== "cancelled") {
      return { ok: false as const, error: `Đơn không chờ thanh toán (${order.status})` };
    }
    payment = await prisma.payment.create({
      data: { orderId: order.id, method: "vietqr", status: "pending", amount: order.total },
    });
  }
  const res = await confirmPayment({
    paymentId: payment.id,
    by: "manual",
    providerRef: `${txn.provider}:${txn.externalId}`,
    note: "Khớp tay giao dịch ngân hàng",
    allowExpired: true,
  });
  if (!res.ok) return res;
  await prisma.bankTransaction.update({
    where: { id: txn.id },
    data: { status: "matched", paymentId: payment.id, note: `Khớp tay vào đơn ${order.code}` },
  });
  return { ok: true as const, orderId: order.id };
}

export async function paymentStatus(paymentId: string) {
  await expireDuePayments();
  const p = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { order: { include: { tickets: true } } },
  });
  if (!p) return null;
  return {
    id: p.id,
    status: p.status,
    method: p.method,
    amount: p.amount,
    confirmedBy: p.confirmedBy,
    order: { id: p.order.id, code: p.order.code, status: p.order.status, customerId: p.order.customerId, agentId: p.order.agentId },
    tickets: p.order.tickets.map((t) => ({ ticketCode: t.ticketCode, status: t.status })),
    qr: p.status === "pending" && p.method === "vietqr" ? await qrInfo(p, p.order.code) : null,
  };
}
