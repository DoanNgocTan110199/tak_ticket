import { prisma } from "@/lib/db";
import { getNumberSetting } from "@/lib/app-settings";

const holdTtlSec = async () => (await getNumberSetting("HOLD_TTL_SEC")) || 300;

export async function expireHolds() {
  await prisma.inventoryHold.updateMany({
    where: { consumed: false, expiresAt: { lt: new Date() } },
    data: { consumed: true },
  });
}

const COUNTED_STATUSES = ["pending_payment", "paid", "issuing", "issued"];

export async function soldAndHeld(productId: string, useDate: string): Promise<number> {
  await expireHolds();
  const [sold, holds] = await Promise.all([
    prisma.orderItem.aggregate({
      _sum: { qty: true },
      where: { productId, order: { useDate, status: { in: COUNTED_STATUSES } } },
    }),
    prisma.inventoryHold.findMany({
      where: { productId, useDate, consumed: false, expiresAt: { gt: new Date() } },
      select: { qty: true, orderId: true },
    }),
  ]);
  // Hold của đơn đã chờ thanh toán/đã bán đã nằm trong "sold" — không cộng lần hai.
  const orderIds = [...new Set(holds.map((h) => h.orderId).filter((x): x is string => !!x))];
  const counted = new Set(
    orderIds.length
      ? (
          await prisma.order.findMany({
            where: { id: { in: orderIds }, status: { in: COUNTED_STATUSES } },
            select: { id: true },
          })
        ).map((o) => o.id)
      : [],
  );
  const held = holds.filter((h) => !h.orderId || !counted.has(h.orderId)).reduce((s, h) => s + h.qty, 0);
  return (sold._sum.qty || 0) + held;
}

export async function reserveCapacity(input: {
  productId: string;
  useDate: string;
  qty: number;
  capacity: number;
  orderId?: string;
}) {
  if (input.capacity <= 0) return { ok: true as const, holdId: null as string | null };
  await expireHolds();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (await holdTtlSec()) * 1000);
  const holdId = globalThis.crypto.randomUUID();
  // Kiểm tra tồn + tạo hold trong MỘT câu INSERT ... SELECT có điều kiện:
  // SQLite giữ khóa ghi suốt câu lệnh nên hai đơn đồng thời (kể cả khác tiến
  // trình, cùng file DB) không thể cùng thấy "còn chỗ" rồi cùng giữ vượt sức
  // chứa. "used" tính đúng như soldAndHeld: vé đã bán/giữ của đơn đã chốt
  // (pending_payment/paid/issuing/issued) + hold còn hạn của đơn chưa chốt.
  const inserted = await prisma.$executeRaw`
    INSERT INTO "InventoryHold" ("id", "productId", "useDate", "qty", "orderId", "expiresAt", "consumed", "createdAt")
    SELECT ${holdId}, ${input.productId}, ${input.useDate}, ${input.qty}, ${input.orderId ?? null}, ${expiresAt}, 0, ${now}
    WHERE (
      (SELECT COALESCE(SUM(oi."qty"), 0)
         FROM "OrderItem" oi
         JOIN "Order" o ON o."id" = oi."orderId"
        WHERE oi."productId" = ${input.productId}
          AND o."useDate" = ${input.useDate}
          AND o."status" IN ('pending_payment', 'paid', 'issuing', 'issued'))
      +
      (SELECT COALESCE(SUM(h."qty"), 0)
         FROM "InventoryHold" h
         LEFT JOIN "Order" o ON o."id" = h."orderId"
        WHERE h."productId" = ${input.productId}
          AND h."useDate" = ${input.useDate}
          AND h."consumed" = 0
          AND h."expiresAt" > ${now}
          AND (h."orderId" IS NULL OR o."id" IS NULL
               OR o."status" NOT IN ('pending_payment', 'paid', 'issuing', 'issued')))
    ) + ${input.qty} <= ${input.capacity}`;
  if (inserted !== 1) {
    return { ok: false as const, error: "Hết chỗ / hết tồn cho ngày này" };
  }
  return { ok: true as const, holdId };
}

export async function consumeHoldsForOrder(orderId: string) {
  await prisma.inventoryHold.updateMany({
    where: { orderId, consumed: false },
    data: { consumed: true },
  });
}

export async function releaseHoldsForOrder(orderId: string) {
  await prisma.inventoryHold.updateMany({
    where: { orderId, consumed: false },
    data: { consumed: true },
  });
}
