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
  const used = await soldAndHeld(input.productId, input.useDate);
  if (used + input.qty > input.capacity) {
    return { ok: false as const, error: "Hết chỗ / hết tồn cho ngày này" };
  }
  const hold = await prisma.inventoryHold.create({
    data: {
      productId: input.productId,
      useDate: input.useDate,
      qty: input.qty,
      orderId: input.orderId ?? null,
      expiresAt: new Date(Date.now() + (await holdTtlSec()) * 1000),
    },
  });
  return { ok: true as const, holdId: hold.id };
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
