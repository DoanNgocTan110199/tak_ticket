import type { PriceRule, TicketProduct, Voucher } from "@prisma/client";

export function isWeekend(date = new Date()) {
  const d = date.getDay();
  return d === 0 || d === 6;
}

export function effectivePrice(
  product: TicketProduct,
  rules: PriceRule[],
  channel: string,
  at = new Date(),
): number {
  const dayType = isWeekend(at) ? "weekend" : "weekday";
  const hhmm = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  const scored = rules
    .filter((r) => r.channel === "any" || r.channel === channel)
    .filter((r) => r.dayType === "any" || r.dayType === dayType)
    .filter((r) => {
      if (!r.fromTime || !r.toTime) return true;
      return hhmm >= r.fromTime && hhmm <= r.toTime;
    })
    .sort((a, b) => {
      const spec = (x: PriceRule) =>
        (x.channel !== "any" ? 2 : 0) + (x.dayType !== "any" ? 1 : 0) + (x.fromTime ? 1 : 0);
      return spec(b) - spec(a);
    });
  return scored[0]?.price ?? product.price;
}

export function applyVoucher(subtotal: number, voucher: Voucher | null): number {
  if (!voucher || !voucher.active) return 0;
  const now = new Date();
  if (voucher.validFrom && now < voucher.validFrom) return 0;
  if (voucher.validTo && now > voucher.validTo) return 0;
  if (voucher.maxUses > 0 && voucher.usedCount >= voucher.maxUses) return 0;
  if (subtotal < voucher.minOrder) return 0;
  if (voucher.discountType === "percent") {
    return Math.min(subtotal, Math.round((subtotal * voucher.discountValue) / 100));
  }
  return Math.min(subtotal, voucher.discountValue);
}
