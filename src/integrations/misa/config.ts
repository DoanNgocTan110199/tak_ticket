/**
 * Cấu hình tích hợp MISA. MISA_MODE:
 *  - simulate (mặc định): không gọi MISA, trả mã giả để chạy trọn luồng khi chưa có tài khoản
 *  - live: gọi API thật theo URL/khóa bên dưới
 *  - off: không tạo job đồng bộ
 */
export type MisaMode = "simulate" | "live" | "off";

const env = (k: string, d = "") => process.env[k]?.trim() || d;
const flag = (k: string, d: boolean) => (process.env[k] ? process.env[k] === "true" : d);

export function misaConfig() {
  const mode = (env("MISA_MODE", "simulate") as MisaMode) || "simulate";
  return {
    mode,
    vatRate: Number(env("VAT_RATE", "10")) || 0,
    meinvoice: {
      enabled: mode !== "off" && flag("MISA_MEINVOICE_ENABLED", true),
      baseUrl: env("MISA_MEINVOICE_BASE_URL", "https://testapi.meinvoice.vn/api/integration"),
      tokenPath: env("MISA_MEINVOICE_TOKEN_PATH", "/auth/token"),
      publishPath: env("MISA_MEINVOICE_PUBLISH_PATH", "/invoice"),
      appId: env("MISA_MEINVOICE_APP_ID"),
      taxCode: env("MISA_MEINVOICE_TAX_CODE"),
      username: env("MISA_MEINVOICE_USERNAME"),
      password: env("MISA_MEINVOICE_PASSWORD"),
      series: env("MISA_MEINVOICE_SERIES", "1C26TAA"),
      /** 5 = ký HSM phía MISA; xem tài liệu meInvoice của doanh nghiệp */
      signType: Number(env("MISA_MEINVOICE_SIGN_TYPE", "5")),
      retailBuyerName: env("MISA_RETAIL_BUYER_NAME", "Khách lẻ không lấy hoá đơn"),
    },
    amis: {
      enabled: mode !== "off" && flag("MISA_AMIS_ENABLED", true),
      baseUrl: env("MISA_AMIS_BASE_URL", "https://actapp.misa.vn"),
      connectPath: env("MISA_AMIS_CONNECT_PATH", "/api/oauth/actopen/connect"),
      savePath: env("MISA_AMIS_SAVE_PATH", "/apir/sync/actopen/save"),
      appId: env("MISA_AMIS_APP_ID"),
      accessCode: env("MISA_AMIS_ACCESS_CODE"),
      orgCompanyCode: env("MISA_AMIS_ORG_COMPANY_CODE"),
      saleVoucherType: Number(env("MISA_AMIS_SALE_VOUCHER_TYPE", "13")),
      refundVoucherType: Number(env("MISA_AMIS_REFUND_VOUCHER_TYPE", "14")),
      retailCustomerCode: env("MISA_AMIS_RETAIL_CUSTOMER_CODE", "KHACHLE"),
      accounts: {
        revenue: env("MISA_ACC_REVENUE", "5113"),
        cash: env("MISA_ACC_CASH", "1111"),
        bank: env("MISA_ACC_BANK", "1121"),
        receivable: env("MISA_ACC_RECEIVABLE", "131"),
        vatOut: env("MISA_ACC_VAT_OUT", "33311"),
        salesReturn: env("MISA_ACC_SALES_RETURN", "5213"),
      },
    },
  };
}

export type MisaConfig = ReturnType<typeof misaConfig>;

/** Trạng thái cấu hình để hiển thị (không lộ bí mật). */
export function misaStatus() {
  const c = misaConfig();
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
