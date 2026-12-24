import { prisma } from "@/lib/db";
import { misaConfig } from "@/integrations/misa/config";
import { amisSaveVoucher, meInvoicePublish } from "@/integrations/misa/client";
import {
  buildSaleLines,
  toAmisRefundVoucher,
  toAmisSaleVoucher,
  toMeInvoicePayload,
  type SaleDoc,
  type SaleLineInput,
} from "@/integrations/misa/mappers";

export type JobKind = "meinvoice_publish" | "amis_sale" | "amis_refund";

export const JOB_LABEL: Record<JobKind, string> = {
  meinvoice_publish: "Hoá đơn điện tử (meInvoice)",
  amis_sale: "Chứng từ bán hàng (AMIS)",
  amis_refund: "Chứng từ hoàn tiền (AMIS)",
};

/** Phút chờ trước lần thử lại thứ n */
const BACKOFF_MIN = [1, 5, 15, 60, 180, 360, 720];

async function enqueue(kind: JobKind, dedupeKey: string, data: { orderId?: string; refId?: string }) {
  try {
    return await prisma.integrationJob.create({
      data: { kind, dedupeKey, orderId: data.orderId ?? null, refId: data.refId ?? null },
    });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return prisma.integrationJob.findUnique({ where: { dedupeKey } });
    throw e;
  }
}

/** Đơn đã phát hành vé → xuất HĐĐT + ghi chứng từ bán hàng. */
export async function enqueueOrderIssued(orderId: string) {
  const cfg = await misaConfig();
  if (cfg.mode === "off") return;
  if (cfg.meinvoice.enabled) await enqueue("meinvoice_publish", `meinvoice:${orderId}`, { orderId, refId: orderId });
  if (cfg.amis.enabled) await enqueue("amis_sale", `amis_sale:${orderId}`, { orderId, refId: orderId });
  kickWorker();
}

/** Hoàn tiền (vé lẻ hoặc huỷ đơn) → chứng từ hoàn + đánh dấu hoá đơn cần điều chỉnh. */
export async function enqueueRefund(refundId: string, orderId: string, reason: string) {
  await prisma.invoice.updateMany({
    where: { orderId, status: "issued" },
    data: { status: "needs_adjustment", error: `Cần lập HĐ điều chỉnh/thay thế: ${reason}` },
  });
  const cfg = await misaConfig();
  if (cfg.mode === "off" || !cfg.amis.enabled) return;
  await enqueue("amis_refund", `amis_refund:${refundId}`, { orderId, refId: refundId });
  kickWorker();
}

function settlementOf(method: string | undefined): SaleDoc["settlement"] {
  if (method === "agent_credit") return "credit";
  if (method === "cash") return "cash";
  return "bank";
}

async function saleDocForOrder(orderId: string): Promise<SaleDoc> {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: { include: { product: true } }, customer: true, agent: true, payments: true, invoices: true },
  });
  const paid = order.payments.find((p) => p.status === "success");
  const inv = order.invoices[0];
  const vatRate = (await misaConfig()).vatRate;
  const lines = buildSaleLines(
    order.items.map<SaleLineInput>((i) => ({
      itemCode: i.product.code,
      itemName: i.product.name,
      qty: i.qty,
      amount: i.amount,
    })),
    order.total,
    vatRate,
  );
  return {
    refId: order.id,
    refNo: order.code,
    date: paid?.paidAt ?? order.updatedAt,
    buyer: {
      code: order.agent?.code ?? order.customer?.code ?? null,
      name: inv?.buyerName || order.agent?.name || order.customer?.name || null,
      taxCode: inv?.taxCode ?? null,
      email: inv?.buyerEmail || order.customer?.email || null,
    },
    settlement: settlementOf(paid?.method),
    vatRate,
    lines,
    totalNet: lines.reduce((s, l) => s + l.net, 0),
    totalVat: lines.reduce((s, l) => s + l.vat, 0),
    total: order.total,
    memo: `Bán vé đơn ${order.code}`,
  };
}

async function refundDoc(refundId: string): Promise<SaleDoc> {
  const refund = await prisma.refundRequest.findUniqueOrThrow({ where: { id: refundId } });
  const base = await saleDocForOrder(refund.orderId);
  let input: SaleLineInput[] = base.lines.map((l) => ({ itemCode: l.itemCode, itemName: l.itemName, qty: l.qty, amount: l.gross }));
  if (refund.ticketId) {
    const t = await prisma.ticket.findUnique({ where: { id: refund.ticketId }, include: { product: true } });
    if (t) input = [{ itemCode: t.product.code, itemName: `${t.product.name} (${t.ticketCode})`, qty: 1, amount: refund.amount }];
  }
  const lines = buildSaleLines(input, refund.amount, base.vatRate);
  return {
    ...base,
    refId: refund.id,
    refNo: `${base.refNo}-HT`,
    date: refund.decidedAt ?? refund.createdAt,
    lines,
    totalNet: lines.reduce((s, l) => s + l.net, 0),
    totalVat: lines.reduce((s, l) => s + l.vat, 0),
    total: refund.amount,
    memo: `Hoàn tiền đơn ${base.refNo}${refund.reason ? ` — ${refund.reason}` : ""}`,
  };
}

async function runHandler(job: { kind: string; orderId: string | null; refId: string | null }) {
  const cfg = await misaConfig();
  if (job.kind === "meinvoice_publish") {
    const doc = await saleDocForOrder(job.orderId!);
    const payload = toMeInvoicePayload(doc, cfg);
    const res = await meInvoicePublish(cfg, payload, doc.refId);
    const data = {
      provider: cfg.mode === "live" ? "misa" : "misa-sim",
      status: "issued",
      series: cfg.meinvoice.series,
      invoiceNo: res.invoiceNo,
      externalId: res.externalId,
      lookupCode: res.lookupCode,
      amountBeforeVat: doc.totalNet,
      vatRate: doc.vatRate,
      vatAmount: doc.totalVat,
      totalAmount: doc.total,
      error: null,
      issuedAt: new Date(),
    };
    const inv = await prisma.invoice.findFirst({ where: { orderId: doc.refId } });
    if (inv) await prisma.invoice.update({ where: { id: inv.id }, data });
    return { externalId: res.externalId, payload, response: res.raw };
  }
  if (job.kind === "amis_sale") {
    const doc = await saleDocForOrder(job.orderId!);
    const payload = toAmisSaleVoucher(doc, cfg);
    const res = await amisSaveVoucher(cfg, payload, doc.refId);
    return { externalId: res.externalId, payload, response: res.raw };
  }
  if (job.kind === "amis_refund") {
    const doc = await refundDoc(job.refId!);
    const payload = toAmisRefundVoucher(doc, cfg);
    const res = await amisSaveVoucher(cfg, payload, doc.refId);
    return { externalId: res.externalId, payload, response: res.raw };
  }
  throw new Error(`Loại job không hỗ trợ: ${job.kind}`);
}

const json = (v: unknown) => JSON.stringify(v ?? null).slice(0, 8000);

async function runJob(id: string) {
  const claim = await prisma.integrationJob.updateMany({
    where: { id, status: "pending" },
    data: { status: "running", attempts: { increment: 1 } },
  });
  if (!claim.count) return null;
  const job = await prisma.integrationJob.findUniqueOrThrow({ where: { id } });
  try {
    const out = await runHandler(job);
    return prisma.integrationJob.update({
      where: { id },
      data: {
        status: "success",
        externalId: out.externalId,
        payload: json(out.payload),
        response: json(out.response),
        lastError: null,
        doneAt: new Date(),
      },
    });
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 1000);
    const final = job.attempts >= job.maxAttempts;
    if (final && job.kind === "meinvoice_publish" && job.orderId) {
      await prisma.invoice.updateMany({ where: { orderId: job.orderId, status: "pending" }, data: { status: "failed", error: msg } });
    }
    const wait = BACKOFF_MIN[Math.min(job.attempts - 1, BACKOFF_MIN.length - 1)]!;
    return prisma.integrationJob.update({
      where: { id },
      data: {
        status: final ? "failed" : "pending",
        lastError: msg,
        nextAttemptAt: new Date(Date.now() + wait * 60_000),
      },
    });
  }
}

let busy = false;

/** Chạy các job đến hạn; job "running" quá 5 phút (tiến trình chết giữa chừng) được trả về hàng đợi. */
export async function processDueJobs(limit = 10) {
  if (busy) return { processed: 0 };
  busy = true;
  try {
    await prisma.integrationJob.updateMany({
      where: { status: "running", updatedAt: { lt: new Date(Date.now() - 5 * 60_000) } },
      data: { status: "pending" },
    });
    const due = await prisma.integrationJob.findMany({
      where: { status: "pending", nextAttemptAt: { lte: new Date() } },
      orderBy: { nextAttemptAt: "asc" },
      take: limit,
      select: { id: true },
    });
    for (const j of due) await runJob(j.id);
    return { processed: due.length };
  } finally {
    busy = false;
  }
}

function kickWorker() {
  setTimeout(() => void processDueJobs().catch((e) => console.error("[integration] kick", e)), 200);
}

/** Thử lại ngay một job (kể cả job đã failed hết lượt). */
export async function retryJob(id: string) {
  const job = await prisma.integrationJob.findUnique({ where: { id } });
  if (!job) return { ok: false as const, error: "Không tìm thấy job" };
  if (job.status === "success") return { ok: false as const, error: "Job đã thành công" };
  if (job.status === "running") return { ok: false as const, error: "Job đang chạy" };
  await prisma.integrationJob.update({
    where: { id },
    data: { status: "pending", nextAttemptAt: new Date(), maxAttempts: Math.max(job.maxAttempts, job.attempts + 1) },
  });
  const done = await runJob(id);
  return { ok: true as const, job: done };
}

export async function cancelJob(id: string) {
  const upd = await prisma.integrationJob.updateMany({
    where: { id, status: { in: ["pending", "failed"] } },
    data: { status: "cancelled", doneAt: new Date() },
  });
  return upd.count ? { ok: true as const } : { ok: false as const, error: "Chỉ huỷ được job đang chờ hoặc lỗi" };
}
