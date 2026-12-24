import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyVoucher, effectivePrice } from "./pricing";

describe("pricing", () => {
  it("uses product price when no rules", () => {
    const product = { price: 100000 } as never;
    assert.equal(effectivePrice(product, [], "pos"), 100000);
  });

  it("applies percent voucher", () => {
    const v = {
      active: true,
      discountType: "percent",
      discountValue: 10,
      maxUses: 0,
      usedCount: 0,
      minOrder: 0,
      validFrom: null,
      validTo: null,
    };
    assert.equal(applyVoucher(200000, v as never), 20000);
  });
});
