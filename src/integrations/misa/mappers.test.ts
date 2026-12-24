import assert from "node:assert/strict";
import { test } from "node:test";
import { allocateTotal, buildSaleLines, readVnd, splitVat, toAmisSaleVoucher, toMeInvoicePayload, type SaleDoc } from "./mappers";
import { defaultMisaConfig } from "./config";

test("splitVat tách giá đã gồm VAT", () => {
  assert.deepEqual(splitVat(110_000, 10), { net: 100_000, vat: 10_000 });
  assert.deepEqual(splitVat(150_000, 10), { net: 136_364, vat: 13_636 });
  assert.deepEqual(splitVat(50_000, 0), { net: 50_000, vat: 0 });
});

test("allocateTotal phân bổ giảm giá, tổng khớp tuyệt đối", () => {
  const out = allocateTotal([100_000, 50_000, 50_000], 180_000);
  assert.deepEqual(out, [90_000, 45_000, 45_000]);
  const odd = allocateTotal([33_333, 33_333, 33_334], 99_999);
  assert.equal(odd.reduce((s, x) => s + x, 0), 99_999);
});

test("buildSaleLines: net + vat = gross từng dòng", () => {
  const lines = buildSaleLines(
    [
      { itemCode: "A", itemName: "Vé A", qty: 2, amount: 200_000 },
      { itemCode: "B", itemName: "Vé B", qty: 1, amount: 150_000 },
    ],
    315_000,
    10,
  );
  assert.equal(lines.reduce((s, l) => s + l.gross, 0), 315_000);
  for (const l of lines) assert.equal(l.net + l.vat, l.gross);
});

test("readVnd đọc số tiền bằng chữ", () => {
  assert.equal(readVnd(0), "Không đồng");
  assert.equal(readVnd(150_000), "Một trăm năm mươi nghìn đồng");
  assert.equal(readVnd(21), "Hai mươi mốt đồng");
  assert.equal(readVnd(115), "Một trăm mười lăm đồng");
  assert.equal(readVnd(1_000_000), "Một triệu đồng");
  assert.equal(readVnd(1_005_000), "Một triệu không trăm lẻ năm nghìn đồng");
  assert.equal(readVnd(2_500_000_000), "Hai tỷ năm trăm triệu đồng");
});

test("payload meInvoice / AMIS có tổng khớp đơn", () => {
  const cfg = defaultMisaConfig();
  const lines = buildSaleLines([{ itemCode: "VE-NL", itemName: "Vé người lớn", qty: 2, amount: 300_000 }], 270_000, 10);
  const doc: SaleDoc = {
    refId: "ord1",
    refNo: "DH001",
    date: new Date("2026-12-24T03:00:00Z"),
    buyer: { name: "Nguyễn Văn A" },
    settlement: "bank",
    vatRate: 10,
    lines,
    totalNet: lines.reduce((s, l) => s + l.net, 0),
    totalVat: lines.reduce((s, l) => s + l.vat, 0),
    total: 270_000,
    memo: "Bán vé đơn DH001",
  };
  const inv = toMeInvoicePayload(doc, cfg).InvoiceData[0]!;
  assert.equal(inv.TotalAmountOC, 270_000);
  assert.equal(inv.TotalSaleAmountOC + inv.TotalVATAmountOC, 270_000);
  assert.equal(inv.InvDate, "2026-12-24");
  assert.equal(inv.TotalAmountInWords, "Hai trăm bảy mươi nghìn đồng");
  const amis = toAmisSaleVoucher(doc, cfg).voucher[0] as { detail: { debit_account: string; credit_account: string }[] };
  assert.equal(amis.detail[0]!.debit_account, cfg.amis.accounts.bank);
  assert.equal(amis.detail[0]!.credit_account, cfg.amis.accounts.revenue);
});
