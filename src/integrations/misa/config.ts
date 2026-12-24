import { defaultSettings } from "@/lib/app-settings-defs";

/**
 * Cấu hình tích hợp MISA, đọc từ bảng AppSetting (sửa ở "Tham số hệ thống").
 * MISA_MODE:
 *  - simulate (mặc định): không gọi MISA, trả mã giả để chạy trọn luồng khi chưa có tài khoản
 *  - live: gọi API thật
 *  - off: không tạo job đồng bộ
 */
export type MisaMode = "simulate" | "live" | "off";

/** Hàm thuần dựng cấu hình từ một bộ giá trị (dễ test). */
export function buildMisaConfig(s: Record<string, string>) {
  const mode = (["simulate", "live", "off"].includes(s.MISA_MODE ?? "") ? s.MISA_MODE : "simulate") as MisaMode;
  const on = (k: string) => s[k] === "true";
  return {
    mode,
    vatRate: Number(s.VAT_RATE) || 0,
    meinvoice: {
      enabled: mode !== "off" && on("MISA_MEINVOICE_ENABLED"),
      baseUrl: s.MISA_MEINVOICE_BASE_URL!,
      tokenPath: s.MISA_MEINVOICE_TOKEN_PATH!,
      publishPath: s.MISA_MEINVOICE_PUBLISH_PATH!,
      appId: s.MISA_MEINVOICE_APP_ID!,
      taxCode: s.MISA_MEINVOICE_TAX_CODE!,
      username: s.MISA_MEINVOICE_USERNAME!,
      password: s.MISA_MEINVOICE_PASSWORD!,
      series: s.MISA_MEINVOICE_SERIES!,
      signType: Number(s.MISA_MEINVOICE_SIGN_TYPE),
      retailBuyerName: s.MISA_RETAIL_BUYER_NAME!,
    },
    amis: {
      enabled: mode !== "off" && on("MISA_AMIS_ENABLED"),
      baseUrl: s.MISA_AMIS_BASE_URL!,
      connectPath: s.MISA_AMIS_CONNECT_PATH!,
      savePath: s.MISA_AMIS_SAVE_PATH!,
      appId: s.MISA_AMIS_APP_ID!,
      accessCode: s.MISA_AMIS_ACCESS_CODE!,
      orgCompanyCode: s.MISA_AMIS_ORG_COMPANY_CODE!,
      saleVoucherType: Number(s.MISA_AMIS_SALE_VOUCHER_TYPE),
      refundVoucherType: Number(s.MISA_AMIS_REFUND_VOUCHER_TYPE),
      retailCustomerCode: s.MISA_AMIS_RETAIL_CUSTOMER_CODE!,
      accounts: {
        revenue: s.MISA_ACC_REVENUE!,
        cash: s.MISA_ACC_CASH!,
        bank: s.MISA_ACC_BANK!,
        receivable: s.MISA_ACC_RECEIVABLE!,
        vatOut: s.MISA_ACC_VAT_OUT!,
        salesReturn: s.MISA_ACC_SALES_RETURN!,
      },
    },
  };
}

export type MisaConfig = ReturnType<typeof buildMisaConfig>;

/** Cấu hình mặc định (không đụng DB) — dùng cho test. */
export const defaultMisaConfig = () => buildMisaConfig(defaultSettings());

export async function misaConfig(): Promise<MisaConfig> {
  const { getSettings } = await import("@/lib/app-settings");
  return buildMisaConfig(await getSettings());
}

/** Trạng thái cấu hình để hiển thị (không lộ bí mật). */
export async function misaStatus() {
  const c = await misaConfig();
  return {
    mode: c.mode,
    vatRate: c.vatRate,
    meinvoice: {
      enabled: c.meinvoice.enabled,
      baseUrl: c.meinvoice.baseUrl,
      series: c.meinvoice.series,
      configured: !!(c.meinvoice.appId && c.meinvoice.taxCode && c.meinvoice.username && c.meinvoice.password),
    },
    amis: {
      enabled: c.amis.enabled,
      baseUrl: c.amis.baseUrl,
      configured: !!(c.amis.appId && c.amis.accessCode && c.amis.orgCompanyCode),
      accounts: c.amis.accounts,
    },
  };
}
