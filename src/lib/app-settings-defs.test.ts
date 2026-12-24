import assert from "node:assert/strict";
import { test } from "node:test";
import { SETTING_BY_KEY, SETTING_DEFS, defaultSettings, validateSetting } from "./app-settings-defs";
import { buildPaymentConfig } from "../integrations/bank-webhook";
import { buildMisaConfig } from "../integrations/misa/config";

const def = (k: string) => SETTING_BY_KEY.get(k)!;

test("khoá tham số không trùng, có mặc định cho mọi khoá", () => {
  assert.equal(new Set(SETTING_DEFS.map((d) => d.key)).size, SETTING_DEFS.length);
  for (const d of SETTING_DEFS.filter((x) => x.kind === "select")) {
    assert.ok(d.options?.some((o) => o.value === d.default), `${d.key} mặc định nằm trong options`);
  }
});

test("validate số, lựa chọn, chữ số, URL, đường dẫn", () => {
  assert.deepEqual(validateSetting(def("PAYMENT_QR_TTL_MIN"), " 20 "), { ok: true, value: "20" });
  assert.equal(validateSetting(def("PAYMENT_QR_TTL_MIN"), "0").ok, false);
  assert.equal(validateSetting(def("PAYMENT_QR_TTL_MIN"), "abc").ok, false);
  assert.equal(validateSetting(def("MISA_MODE"), "live").ok, true);
  assert.equal(validateSetting(def("MISA_MODE"), "hack").ok, false);
  assert.equal(validateSetting(def("VIETQR_ACCOUNT_NO"), "12a4").ok, false);
  assert.equal(validateSetting(def("MISA_AMIS_BASE_URL"), "ftp://x").ok, false);
  assert.equal(validateSetting(def("MISA_AMIS_SAVE_PATH"), "apir/x").ok, false);
  assert.equal(validateSetting(def("VIETQR_ACCOUNT_NO"), "").ok, true);
});

test("dựng cấu hình thanh toán / MISA từ tham số", () => {
  const pay = buildPaymentConfig({ ...defaultSettings(), VIETQR_ACCOUNT_NO: "123456", VIETQR_BANK_BIN: "970422", PAYMENT_SIMULATE: "false" });
  assert.equal(pay.bankName, "MB Bank");
  assert.equal(pay.configured, true);
  assert.equal(pay.simulateAllowed, false);
  const demo = buildPaymentConfig(defaultSettings());
  assert.equal(demo.configured, false);
  assert.equal(demo.ttlMin, 15);

  const misa = buildMisaConfig({ ...defaultSettings(), MISA_MODE: "off" });
  assert.equal(misa.meinvoice.enabled, false);
  assert.equal(misa.amis.enabled, false);
  assert.equal(buildMisaConfig({ ...defaultSettings(), MISA_MODE: "bogus" }).mode, "simulate");
});
