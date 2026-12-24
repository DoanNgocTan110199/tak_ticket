/**
 * Danh mục tham số hệ thống lưu trong bảng AppSetting (sửa được trên giao diện).
 * Khoá trùng tên biến môi trường cũ, nên .env vẫn dùng được như giá trị dự phòng:
 * giá trị đã lưu > biến môi trường > mặc định.
 * Chỉ khai báo ở đây các tham số nghiệp vụ; hạ tầng (DATABASE_URL, PORT, khoá phiên…) vẫn ở .env.
 */
export type SettingKind = "text" | "number" | "boolean" | "select" | "secret";

export type SettingDef = {
  key: string;
  tab: "payment" | "misa";
  section: string;
  label: string;
  hint?: string;
  kind: SettingKind;
  default: string;
  options?: { value: string; label: string }[];
  suffix?: string;
  min?: number;
  max?: number;
  placeholder?: string;
  /** Ẩn trong khối "Nâng cao" (URL / đường dẫn API hiếm khi đổi) */
  advanced?: boolean;
  /** Chỉ chấp nhận chữ số (vd BIN, mã số thuế) */
  digits?: boolean;
};

/** BIN ngân hàng theo Napas dùng trong VietQR */
export const BANKS: { bin: string; name: string }[] = [
  { bin: "970436", name: "Vietcombank" },
  { bin: "970415", name: "VietinBank" },
  { bin: "970418", name: "BIDV" },
  { bin: "970405", name: "Agribank" },
  { bin: "970407", name: "Techcombank" },
  { bin: "970422", name: "MB Bank" },
  { bin: "970416", name: "ACB" },
  { bin: "970432", name: "VPBank" },
  { bin: "970423", name: "TPBank" },
  { bin: "970403", name: "Sacombank" },
  { bin: "970437", name: "HDBank" },
  { bin: "970441", name: "VIB" },
  { bin: "970448", name: "OCB" },
  { bin: "970426", name: "MSB" },
  { bin: "970443", name: "SHB" },
  { bin: "970431", name: "Eximbank" },
  { bin: "970429", name: "SCB" },
  { bin: "970454", name: "Viet Capital Bank" },
];

export const bankNameOf = (bin: string) => BANKS.find((b) => b.bin === bin)?.name ?? "Ngân hàng";

const bool = [
  { value: "true", label: "Bật" },
  { value: "false", label: "Tắt" },
];

export const SETTING_DEFS: SettingDef[] = [
  // ---------- Thanh toán ----------
  {
    key: "VIETQR_BANK_BIN",
    tab: "payment",
    section: "Tài khoản nhận tiền",
    label: "Ngân hàng nhận tiền",
    kind: "select",
    default: "970436",
    options: BANKS.map((b) => ({ value: b.bin, label: `${b.name} (${b.bin})` })),
  },
  {
    key: "VIETQR_ACCOUNT_NO",
    tab: "payment",
    section: "Tài khoản nhận tiền",
    label: "Số tài khoản",
    hint: "Để trống = dùng số demo, mã QR không nhận được tiền thật",
    kind: "text",
    default: "",
    digits: true,
    placeholder: "VD: 0123456789",
  },
  {
    key: "VIETQR_ACCOUNT_NAME",
    tab: "payment",
    section: "Tài khoản nhận tiền",
    label: "Tên chủ tài khoản",
    hint: "Viết hoa không dấu, giống tên trên ngân hàng",
    kind: "text",
    default: "",
    placeholder: "CONG TY ABC",
  },
  {
    key: "PAYMENT_QR_TTL_MIN",
    tab: "payment",
    section: "Phiên thanh toán",
    label: "Thời hạn mã QR",
    hint: "Quá hạn mà chưa có tiền thì đơn tự huỷ và nhả chỗ",
    kind: "number",
    default: "15",
    suffix: "phút",
    min: 1,
    max: 1440,
  },
  {
    key: "HOLD_TTL_SEC",
    tab: "payment",
    section: "Phiên thanh toán",
    label: "Thời gian giữ chỗ khi tạo đơn",
    kind: "number",
    default: "300",
    suffix: "giây",
    min: 30,
    max: 86400,
  },
  {
    key: "APPROVAL_THRESHOLD_VND",
    tab: "payment",
    section: "Duyệt 2 bước (RBAC-4)",
    label: "Ngưỡng tiền phải duyệt 2 bước",
    hint: "Hoàn/đổi vé, xác nhận tiền thủ công, khớp tay ngân hàng, sửa hạn mức đại lý trên ngưỡng này phải có người khác duyệt khi RBAC_MODE=enforce. Mặc định 500.000đ là đề xuất, Đoàn chỉnh theo vận hành.",
    kind: "number",
    default: "500000",
    suffix: "đ",
    min: 0,
    max: 1000000000,
  },
  {
    key: "APPROVAL_EXPIRY_HOURS",
    tab: "payment",
    section: "Duyệt 2 bước (RBAC-4)",
    label: "Hạn duyệt đề xuất",
    hint: "Đề xuất quá hạn chưa duyệt sẽ hết hiệu lực, phải đề xuất lại.",
    kind: "number",
    default: "72",
    suffix: "giờ",
    min: 1,
    max: 720,
  },
  {
    key: "PAYMENT_SIMULATE",
    tab: "payment",
    section: "Phiên thanh toán",
    label: "Nút “Giả lập tiền về” (demo)",
    hint: "Tắt khi chạy thật để không ai tự xác nhận được thanh toán",
    kind: "select",
    default: "true",
    options: bool,
  },
  {
    key: "SEPAY_WEBHOOK_API_KEY",
    tab: "payment",
    section: "Webhook ngân hàng",
    label: "SePay — API Key",
    hint: "Đặt cùng giá trị trong SePay › Webhooks (chứng thực API Key). Để trống = tắt webhook SePay",
    kind: "secret",
    default: "",
  },
  {
    key: "CASSO_SECURE_TOKEN",
    tab: "payment",
    section: "Webhook ngân hàng",
    label: "Casso — Secure Token",
    hint: "Để trống = tắt webhook Casso",
    kind: "secret",
    default: "",
  },

  // ---------- MISA: chung ----------
  {
    key: "MISA_MODE",
    tab: "misa",
    section: "Chung",
    label: "Chế độ đồng bộ",
    hint: "Giả lập: chạy trọn luồng nhưng không gửi sang MISA. Chỉ chọn “Kết nối thật” sau khi đã chạy thử trên môi trường test của MISA",
    kind: "select",
    default: "simulate",
    options: [
      { value: "simulate", label: "Giả lập (chưa gửi sang MISA)" },
      { value: "live", label: "Kết nối thật" },
      { value: "off", label: "Tắt đồng bộ" },
    ],
  },
  {
    key: "VAT_RATE",
    tab: "misa",
    section: "Chung",
    label: "Thuế suất GTGT",
    hint: "Giá vé đã gồm VAT; hệ thống tự tách tiền trước thuế",
    kind: "number",
    default: "10",
    suffix: "%",
    min: 0,
    max: 100,
  },

  // ---------- meInvoice ----------
  { key: "MISA_MEINVOICE_ENABLED", tab: "misa", section: "meInvoice (hoá đơn điện tử)", label: "Xuất hoá đơn điện tử", kind: "select", default: "true", options: bool },
  { key: "MISA_MEINVOICE_APP_ID", tab: "misa", section: "meInvoice (hoá đơn điện tử)", label: "AppID", kind: "text", default: "" },
  { key: "MISA_MEINVOICE_TAX_CODE", tab: "misa", section: "meInvoice (hoá đơn điện tử)", label: "Mã số thuế đơn vị bán", kind: "text", default: "", digits: true },
  { key: "MISA_MEINVOICE_USERNAME", tab: "misa", section: "meInvoice (hoá đơn điện tử)", label: "Tài khoản", kind: "text", default: "" },
  { key: "MISA_MEINVOICE_PASSWORD", tab: "misa", section: "meInvoice (hoá đơn điện tử)", label: "Mật khẩu", kind: "secret", default: "" },
  {
    key: "MISA_MEINVOICE_SERIES",
    tab: "misa",
    section: "meInvoice (hoá đơn điện tử)",
    label: "Ký hiệu hoá đơn",
    hint: "Ký hiệu đã đăng ký với cơ quan thuế, VD 1C26TAA",
    kind: "text",
    default: "1C26TAA",
  },
  { key: "MISA_RETAIL_BUYER_NAME", tab: "misa", section: "meInvoice (hoá đơn điện tử)", label: "Tên người mua khi khách không lấy hoá đơn", kind: "text", default: "Khách lẻ không lấy hoá đơn" },
  { key: "MISA_MEINVOICE_SIGN_TYPE", tab: "misa", section: "meInvoice (hoá đơn điện tử)", label: "Kiểu ký số", hint: "Theo tài liệu meInvoice của doanh nghiệp", kind: "number", default: "5", min: 1, max: 10, advanced: true },
  { key: "MISA_MEINVOICE_BASE_URL", tab: "misa", section: "meInvoice (hoá đơn điện tử)", label: "URL API", kind: "text", default: "https://testapi.meinvoice.vn/api/integration", advanced: true },
  { key: "MISA_MEINVOICE_TOKEN_PATH", tab: "misa", section: "meInvoice (hoá đơn điện tử)", label: "Đường dẫn lấy token", kind: "text", default: "/auth/token", advanced: true },
  { key: "MISA_MEINVOICE_PUBLISH_PATH", tab: "misa", section: "meInvoice (hoá đơn điện tử)", label: "Đường dẫn phát hành hoá đơn", kind: "text", default: "/invoice", advanced: true },

  // ---------- AMIS ----------
  { key: "MISA_AMIS_ENABLED", tab: "misa", section: "AMIS Kế toán (chứng từ)", label: "Đẩy chứng từ sang AMIS", kind: "select", default: "true", options: bool },
  { key: "MISA_AMIS_APP_ID", tab: "misa", section: "AMIS Kế toán (chứng từ)", label: "AppID", kind: "text", default: "" },
  { key: "MISA_AMIS_ACCESS_CODE", tab: "misa", section: "AMIS Kế toán (chứng từ)", label: "Access code", kind: "secret", default: "" },
  { key: "MISA_AMIS_ORG_COMPANY_CODE", tab: "misa", section: "AMIS Kế toán (chứng từ)", label: "Mã công ty (org_company_code)", kind: "text", default: "" },
  { key: "MISA_AMIS_RETAIL_CUSTOMER_CODE", tab: "misa", section: "AMIS Kế toán (chứng từ)", label: "Mã khách lẻ", hint: "Mã đối tượng dùng cho đơn không có khách / đại lý", kind: "text", default: "KHACHLE" },
  { key: "MISA_AMIS_SALE_VOUCHER_TYPE", tab: "misa", section: "AMIS Kế toán (chứng từ)", label: "Loại chứng từ bán hàng", kind: "number", default: "13", min: 0, max: 999, advanced: true },
  { key: "MISA_AMIS_REFUND_VOUCHER_TYPE", tab: "misa", section: "AMIS Kế toán (chứng từ)", label: "Loại chứng từ hoàn tiền", kind: "number", default: "14", min: 0, max: 999, advanced: true },
  { key: "MISA_AMIS_BASE_URL", tab: "misa", section: "AMIS Kế toán (chứng từ)", label: "URL API", kind: "text", default: "https://actapp.misa.vn", advanced: true },
  { key: "MISA_AMIS_CONNECT_PATH", tab: "misa", section: "AMIS Kế toán (chứng từ)", label: "Đường dẫn kết nối", kind: "text", default: "/api/oauth/actopen/connect", advanced: true },
  { key: "MISA_AMIS_SAVE_PATH", tab: "misa", section: "AMIS Kế toán (chứng từ)", label: "Đường dẫn ghi chứng từ", kind: "text", default: "/apir/sync/actopen/save", advanced: true },

  // ---------- Hạch toán ----------
  { key: "MISA_ACC_REVENUE", tab: "misa", section: "Tài khoản hạch toán", label: "Doanh thu", kind: "text", default: "5113" },
  { key: "MISA_ACC_CASH", tab: "misa", section: "Tài khoản hạch toán", label: "Tiền mặt", kind: "text", default: "1111" },
  { key: "MISA_ACC_BANK", tab: "misa", section: "Tài khoản hạch toán", label: "Tiền gửi ngân hàng", kind: "text", default: "1121" },
  { key: "MISA_ACC_RECEIVABLE", tab: "misa", section: "Tài khoản hạch toán", label: "Phải thu khách hàng (công nợ đại lý)", kind: "text", default: "131" },
  { key: "MISA_ACC_VAT_OUT", tab: "misa", section: "Tài khoản hạch toán", label: "Thuế GTGT đầu ra", kind: "text", default: "33311" },
  { key: "MISA_ACC_SALES_RETURN", tab: "misa", section: "Tài khoản hạch toán", label: "Hàng bán bị trả lại", kind: "text", default: "5213" },
];

export const SETTING_BY_KEY = new Map(SETTING_DEFS.map((d) => [d.key, d]));

export function defaultSettings(): Record<string, string> {
  return Object.fromEntries(SETTING_DEFS.map((d) => [d.key, d.default]));
}

/** Kiểm tra / chuẩn hoá giá trị người dùng nhập. Trả lỗi tiếng Việt nếu sai. */
export function validateSetting(def: SettingDef, raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const v = raw.trim();
  if (def.kind === "number") {
    if (v === "" || !/^-?\d+$/.test(v)) return { ok: false, error: `${def.label}: nhập số nguyên` };
    const n = Number(v);
    if (def.min != null && n < def.min) return { ok: false, error: `${def.label}: tối thiểu ${def.min}` };
    if (def.max != null && n > def.max) return { ok: false, error: `${def.label}: tối đa ${def.max}` };
    return { ok: true, value: String(n) };
  }
  if (def.kind === "select") {
    if (!def.options?.some((o) => o.value === v)) return { ok: false, error: `${def.label}: lựa chọn không hợp lệ` };
    return { ok: true, value: v };
  }
  if (def.digits && v && !/^\d+$/.test(v)) return { ok: false, error: `${def.label}: chỉ gồm chữ số` };
  if (v.length > 300) return { ok: false, error: `${def.label}: quá dài` };
  if (def.key.endsWith("_BASE_URL") && v && !/^https?:\/\//i.test(v)) return { ok: false, error: `${def.label}: phải bắt đầu bằng http(s)://` };
  if (def.key.endsWith("_PATH") && v && !v.startsWith("/")) return { ok: false, error: `${def.label}: phải bắt đầu bằng /` };
  return { ok: true, value: v };
}
