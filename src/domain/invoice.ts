import { prisma } from "@/lib/db";
import { invoiceNumber } from "@/lib/ids";
import { misaConfig } from "@/integrations/misa/config";
import { splitVat } from "@/integrations/misa/mappers";

/**
 * Tạo bản ghi hoá đơn cho đơn đã phát hành vé. Khi bật MISA meInvoice, hoá đơn ở trạng thái
 * pending tới khi job meinvoice_publish nhận số hoá đơn từ MISA.
 */
export async function issueInvoice(orderId: string, buyer?: { name?: string | null; taxCode?: string | null; email?: string | null }) {
  const existing = await prisma.invoice.findFirst({ where: { orderId } });
  if (existing) return existing;
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
  const cfg = await misaConfig();
  const viaMisa = cfg.mode !== "off" && cfg.meinvoice.enabled;
  const { net, vat } = splitVat(order.total, cfg.vatRate);
  return prisma.invoice.create({
    data: {
      orderId,
      number: invoiceNumber(),
      provider: viaMisa ? (cfg.mode === "live" ? "misa" : "misa-sim") : "stub",
      status: viaMisa ? "pending" : "issued",
      series: viaMisa ? cfg.meinvoice.series : null,
      taxCode: buyer?.taxCode ?? null,
      buyerName: buyer?.name ?? null,
      buyerEmail: buyer?.email ?? null,
      amountBeforeVat: net,
      vatRate: cfg.vatRate,
      vatAmount: vat,
      totalAmount: order.total,
    },
  });
}
