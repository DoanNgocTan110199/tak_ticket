import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildVietQrPayload, crc16ccitt, parseTlv, sanitizeTransferContent } from "./vietqr";
import { extractTransferCode } from "./bank-webhook";

describe("vietqr", () => {
  it("crc16 CCITT-FALSE check value", () => {
    assert.equal(crc16ccitt("123456789"), "29B1");
  });

  it("builds dynamic payload with amount, content and valid CRC", () => {
    const p = buildVietQrPayload({ bankBin: "970436", accountNo: "0123456789", amount: 150000, content: "TAKAB12CD34" });
    const f = parseTlv(p);
    assert.equal(f["00"], "01");
    assert.equal(f["01"], "12");
    assert.equal(f["53"], "704");
    assert.equal(f["54"], "150000");
    assert.equal(f["58"], "VN");
    assert.equal(parseTlv(f["62"]!)["08"], "TAKAB12CD34");
    const acct = parseTlv(parseTlv(f["38"]!)["01"]!);
    assert.equal(acct["00"], "970436");
    assert.equal(acct["01"], "0123456789");
    assert.equal(p.slice(-4), crc16ccitt(p.slice(0, -4)));
  });

  it("static QR when no amount", () => {
    const f = parseTlv(buildVietQrPayload({ bankBin: "970436", accountNo: "1" }));
    assert.equal(f["01"], "11");
    assert.equal(f["54"], undefined);
  });

  it("sanitizes Vietnamese content", () => {
    assert.equal(sanitizeTransferContent("Thanh toán vé #Đơn-1"), "Thanh toan ve Don1");
  });

  it("extracts transfer code even when bank adds prefix/spaces", () => {
    assert.equal(extractTransferCode("MBVCB.123456.TAK AB12CD34.CT tu 0123"), "TAKAB12CD34");
    assert.equal(extractTransferCode("ck tak-ab12cd34 thanh toan"), "TAKAB12CD34");
    assert.equal(extractTransferCode("chuyen tien an trua"), null);
  });
});
