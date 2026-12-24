import { prisma } from "@/lib/db";

/**
 * Giành một lượt voucher bằng MỘT câu UPDATE có điều kiện (nguyên tử trên SQLite,
 * kể cả nhiều tiến trình cùng ghi một file DB): chỉ tăng usedCount khi voucher
 * còn active, còn trong thời hạn và chưa hết lượt (maxUses = 0 là không giới hạn).
 * Trả về true nếu giành được lượt.
 */
export async function claimVoucherUse(code: string): Promise<boolean> {
  const now = new Date();
  const changed = await prisma.$executeRaw`
    UPDATE "Voucher"
    SET "usedCount" = "usedCount" + 1
    WHERE "code" = ${code}
      AND "active" = 1
      AND ("maxUses" = 0 OR "usedCount" < "maxUses")
      AND ("validFrom" IS NULL OR "validFrom" <= ${now})
      AND ("validTo" IS NULL OR "validTo" >= ${now})`;
  return changed === 1;
}

/**
 * Nhả lượt voucher đã giành cho một đơn chưa phát hành (huỷ/hết hạn chờ thanh toán).
 * Cờ voucherClaimed trên đơn được lật true -> false bằng updateMany có điều kiện
 * trước, nên gọi lặp/đồng thời cũng chỉ nhả đúng một lần.
 */
export async function releaseVoucherForOrder(orderId: string): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { voucherCode: true, voucherClaimed: true },
  });
  if (!order?.voucherCode || !order.voucherClaimed) return;
  const flipped = await prisma.order.updateMany({
    where: { id: orderId, voucherClaimed: true },
    data: { voucherClaimed: false },
  });
  if (!flipped.count) return;
  await prisma.$executeRaw`
    UPDATE "Voucher"
    SET "usedCount" = "usedCount" - 1
    WHERE "code" = ${order.voucherCode} AND "usedCount" > 0`;
}
