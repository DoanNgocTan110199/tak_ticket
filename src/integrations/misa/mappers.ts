import type { MisaConfig } from "./config";

/**
 * Chuyển dữ liệu bán vé sang payload MISA. Hàm thuần, không gọi DB / mạng.
 * Lưu ý: tên trường bám theo tài liệu tích hợp meInvoice / AMIS Kế toán (actopen);
 * cần đối chiếu lại với tài liệu & sandbox của doanh nghiệp trước khi bật MISA_MODE=live.
 */

export type SaleLineInput = { itemCode: string; itemName: string; qty: number; amount: number };

export type SaleLine = SaleLineInput & {
  /** Thành tiền đã gồm VAT sau phân bổ giảm giá */
  gross: number;
  net: number;
  vat: number;
  unitPriceNet: number;
};

export type SaleDoc = {
  refId: string;
  refNo: string;
  date: Date;
  buyer: { code?: string | null; name?: string | null; taxCode?: string | null; email?: string | null; address?: string | null };
  /** cash = tiền mặt/POS, bank = chuyển khoản, credit = công nợ đại lý */
  settlement: "cash" | "bank" | "credit";
  vatRate: number;
  lines: SaleLine[];
  totalNet: number;
  totalVat: number;
  total: number;
  memo: string;
};

/** Giá vé đã gồm VAT → tách tiền trước thuế và thuế. */
export function splitVat(gross: number, ratePercent: number) {
  if (ratePercent <= 0) return { net: gross, vat: 0 };
  const net = Math.round(gross / (1 + ratePercent / 100));
  return { net, vat: gross - net };
}

/** Phân bổ tổng tiền thực thu (sau voucher) theo tỷ lệ từng dòng; dòng cuối nhận phần dư làm tròn. */
export function allocateTotal(amounts: number[], total: number): number[] {
  const sum = amounts.reduce((s, a) => s + a, 0);
  if (sum <= 0) return amounts.map((_, i) => (i === amounts.length - 1 ? total : 0));
  const out = amounts.map((a) => Math.floor((a * total) / sum));
  out[out.length - 1]! += total - out.reduce((s, a) => s + a, 0);
  return out;
}

export function buildSaleLines(lines: SaleLineInput[], total: number, vatRate: number): SaleLine[] {
  const grosses = allocateTotal(
    lines.map((l) => l.amount),
    total,
  );
  return lines.map((l, i) => {
    const gross = grosses[i]!;
    const { net, vat } = splitVat(gross, vatRate);
    return { ...l, gross, net, vat, unitPriceNet: l.qty ? Math.round(net / l.qty) : net };
  });
}

const DIGITS = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];

function readTriple(n: number, full: boolean): string {
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const u = n % 10;
  const parts: string[] = [];
  if (full || h > 0) parts.push(`${DIGITS[h]} trăm`);
  if (t > 1) {
    parts.push(`${DIGITS[t]} mươi`);
    if (u === 1) parts.push("mốt");
    else if (u === 5) parts.push("lăm");
    else if (u > 0) parts.push(DIGITS[u]!);
  } else if (t === 1) {
    parts.push("mười");
    if (u === 5) parts.push("lăm");
    else if (u > 0) parts.push(DIGITS[u]!);
  } else if (u > 0) {
    if (full || h > 0) parts.push("lẻ");
    parts.push(DIGITS[u]!);
  }
  return parts.join(" ");
}

/** Đọc số tiền VND bằng chữ (dùng trên hoá đơn), hỗ trợ tới hàng trăm tỷ. */
export function readVnd(amount: number): string {
  let n = Math.round(Math.abs(amount));
  if (n === 0) return "Không đồng";
  const units = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ", "triệu tỷ"];
  const groups: number[] = [];
  while (n > 0) {
    groups.push(n % 1000);
    n = Math.floor(n / 1000);
  }
  const words: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]!;
    if (g === 0) continue;
    words.push(readTriple(g, i < groups.length - 1));
    if (units[i]) words.push(units[i]!);
  }
  const s = words.join(" ").replace(/\s+/g, " ").trim();
  return `${amount < 0 ? "Âm " : ""}${s.charAt(0).toUpperCase()}${s.slice(1)} đồng`;
}

const ymd = (d: Date) => {
  const p = (x: number) => String(x).padStart(2, "0");
  // Ngày theo giờ Việt Nam
  const vn = new Date(d.getTime() + 7 * 3600_000);
  return `${vn.getUTCFullYear()}-${p(vn.getUTCMonth() + 1)}-${p(vn.getUTCDate())}`;
};

export function toMeInvoicePayload(doc: SaleDoc, cfg: MisaConfig) {
  const c = cfg.meinvoice;
  const rateName = doc.vatRate > 0 ? `${doc.vatRate}%` : "KCT";
  const hasCompany = !!doc.buyer.taxCode;
  return {
    SignType: c.signType,
    InvoiceData: [
      {
        RefID: doc.refId,
        InvSeries: c.series,
        InvDate: ymd(doc.date),
        CurrencyCode: "VND",
        ExchangeRate: 1,
        PaymentMethodName: doc.settlement === "cash" ? "TM" : doc.settlement === "bank" ? "CK" : "TM/CK",
        BuyerLegalName: hasCompany ? doc.buyer.name || "" : "",
        BuyerTaxCode: doc.buyer.taxCode || "",
        BuyerAddress: doc.buyer.address || "",
        BuyerFullName: doc.buyer.name || c.retailBuyerName,
        BuyerEmail: doc.buyer.email || "",
        TotalSaleAmountOC: doc.totalNet,
        TotalSaleAmount: doc.totalNet,
        TotalVATAmountOC: doc.totalVat,
        TotalVATAmount: doc.totalVat,
        TotalAmountOC: doc.total,
        TotalAmount: doc.total,
        TotalAmountInWords: readVnd(doc.total),
        OriginalInvoiceDetail: doc.lines.map((l, i) => ({
          ItemType: 1,
          LineNumber: i + 1,
          SortOrder: i + 1,
          ItemCode: l.itemCode,
          ItemName: l.itemName,
          UnitName: "Vé",
          Quantity: l.qty,
          UnitPrice: l.unitPriceNet,
          AmountOC: l.net,
          Amount: l.net,
          VATRateName: rateName,
          VATAmountOC: l.vat,
          VATAmount: l.vat,
        })),
        TaxRateInfo: [{ VATRateName: rateName, AmountWithoutVATOC: doc.totalNet, VATAmountOC: doc.totalVat }],
      },
    ],
  };
}

function settlementAccount(doc: SaleDoc, cfg: MisaConfig) {
  const a = cfg.amis.accounts;
  return doc.settlement === "cash" ? a.cash : doc.settlement === "bank" ? a.bank : a.receivable;
}

function amisEnvelope(cfg: MisaConfig, doc: SaleDoc, voucher: Record<string, unknown>) {
  const customerCode = doc.buyer.code || cfg.amis.retailCustomerCode;
  return {
    app_id: cfg.amis.appId,
    org_company_code: cfg.amis.orgCompanyCode,
    voucher: [voucher],
    dictionary: [
      {
        dictionary_type: 1,
        account_object_code: customerCode,
        account_object_name: doc.buyer.name || "Khách lẻ",
        company_tax_code: doc.buyer.taxCode || "",
        email_address: doc.buyer.email || "",
        is_customer: true,
      },
    ],
  };
}

/** Chứng từ bán hàng: Nợ TK thu tiền (111/112/131) / Có 5113 + Có 33311. */
export function toAmisSaleVoucher(doc: SaleDoc, cfg: MisaConfig) {
  const a = cfg.amis.accounts;
  const debit = settlementAccount(doc, cfg);
  return amisEnvelope(cfg, doc, {
    voucher_type: cfg.amis.saleVoucherType,
    is_get_new_id: true,
    org_refid: doc.refId,
    org_refno: doc.refNo,
    is_allow_group: false,
    refdate: ymd(doc.date),
    posted_date: ymd(doc.date),
    account_object_code: doc.buyer.code || cfg.amis.retailCustomerCode,
    account_object_name: doc.buyer.name || "Khách lẻ",
    journal_memo: doc.memo,
    total_amount_oc: doc.totalNet,
    total_amount: doc.totalNet,
    total_vat_amount_oc: doc.totalVat,
    total_vat_amount: doc.totalVat,
    detail: doc.lines.map((l, i) => ({
      sort_order: i + 1,
      inventory_item_code: l.itemCode,
      description: l.itemName,
      unit_name: "Vé",
      quantity: l.qty,
      unit_price: l.unitPriceNet,
      amount_oc: l.net,
      amount: l.net,
      debit_account: debit,
      credit_account: a.revenue,
      vat_rate: doc.vatRate,
      vat_amount_oc: l.vat,
      vat_amount: l.vat,
      vat_account: a.vatOut,
    })),
  });
}

/** Chứng từ hoàn tiền: Nợ 5213 + Nợ 33311 / Có TK đã thu (111/112/131). */
export function toAmisRefundVoucher(doc: SaleDoc, cfg: MisaConfig) {
  const a = cfg.amis.accounts;
  const credit = settlementAccount(doc, cfg);
  return amisEnvelope(cfg, doc, {
    voucher_type: cfg.amis.refundVoucherType,
    is_get_new_id: true,
    org_refid: doc.refId,
    org_refno: doc.refNo,
    is_allow_group: false,
    refdate: ymd(doc.date),
    posted_date: ymd(doc.date),
    account_object_code: doc.buyer.code || cfg.amis.retailCustomerCode,
    account_object_name: doc.buyer.name || "Khách lẻ",
    journal_memo: doc.memo,
    total_amount_oc: doc.totalNet,
    total_amount: doc.totalNet,
    total_vat_amount_oc: doc.totalVat,
    total_vat_amount: doc.totalVat,
    detail: doc.lines.map((l, i) => ({
      sort_order: i + 1,
      inventory_item_code: l.itemCode,
      description: l.itemName,
      unit_name: "Vé",
      quantity: l.qty,
      unit_price: l.unitPriceNet,
      amount_oc: l.net,
      amount: l.net,
      debit_account: a.salesReturn,
      credit_account: credit,
      vat_rate: doc.vatRate,
      vat_amount_oc: l.vat,
      vat_amount: l.vat,
      vat_account: a.vatOut,
    })),
  });
}
