import { prisma } from "@/lib/db";

/** RBAC-3: ca đang mở của thu ngân (một thu ngân tối đa một ca mở). */
export async function openShiftOf(cashierId: string) {
  return prisma.shift.findFirst({
    where: { cashierId, status: "open" },
    include: { counter: true, site: true },
    orderBy: { openedAt: "desc" },
  });
}

/** Tổng tiền theo phương thức của các thanh toán thành công trong ca. */
export async function shiftTotals(shiftId: string) {
  const payments = await prisma.payment.findMany({
    where: { order: { shiftId }, status: "success" },
    select: { method: true, amount: true },
  });
  const refunds = await prisma.refundRequest.findMany({
    where: { order: { shiftId }, status: { in: ["approved", "done", "completed"] } },
    select: { amount: true },
  });
  const cashIn = payments.filter((p) => p.method === "cash" || p.method === "pos").reduce((s, p) => s + p.amount, 0);
  const qrTotal = payments.filter((p) => p.method === "vietqr" || p.method === "qr").reduce((s, p) => s + p.amount, 0);
  const refundTotal = refunds.reduce((s, r) => s + r.amount, 0);
  const orderCount = await prisma.order.count({ where: { shiftId } });
  return { cashIn, qrTotal, refundTotal, orderCount };
}

export async function closeShift(shiftId: string, countedCash: number, note?: string) {
  const shift = await prisma.shift.findUnique({ where: { id: shiftId } });
  if (!shift) return { ok: false as const, error: "Không tìm thấy ca" };
  if (shift.status !== "open") return { ok: false as const, error: "Ca đã đóng" };
  const totals = await shiftTotals(shiftId);
  const expectedCash = shift.openingCash + totals.cashIn - totals.refundTotal;
  const updated = await prisma.shift.update({
    where: { id: shiftId },
    data: {
      status: "closed", closedAt: new Date(), countedCash,
      expectedCash, cashDiff: countedCash - expectedCash, qrTotal: totals.qrTotal,
      note: note ?? shift.note,
    },
    include: { counter: true, site: true },
  });
  return { ok: true as const, shift: updated, totals };
}
