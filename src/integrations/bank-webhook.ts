import { timingSafeEqual } from "crypto";
import { bankNameOf } from "@/lib/app-settings-defs";

/** Tiền tố nội dung chuyển khoản do hệ thống sinh: TAK + 8 ký tự. */
export const TRANSFER_PREFIX = "TAK";
const CODE_LEN = 8;

export type IncomingBankTxn = {
  provider: "sepay" | "casso" | "simulate" | "manual";
  externalId: string;
  amount: number;
  content: string;
  accountNo?: string | null;
  transactedAt: Date;
  raw?: unknown;
};

/** Dựng cấu hình thanh toán từ bộ tham số (hàm thuần). */
export function buildPaymentConfig(s: Record<string, string>) {
  return {
    bankBin: s.VIETQR_BANK_BIN || "970436",
    bankName: bankNameOf(s.VIETQR_BANK_BIN || "970436"),
    accountNo: s.VIETQR_ACCOUNT_NO || "0000000000",
    accountName: s.VIETQR_ACCOUNT_NAME || "CONG TY DEMO TAK",
    ttlMin: Number(s.PAYMENT_QR_TTL_MIN) || 15,
    simulateAllowed: s.PAYMENT_SIMULATE === "true",
    sepayApiKey: s.SEPAY_WEBHOOK_API_KEY || "",
    cassoSecureToken: s.CASSO_SECURE_TOKEN || "",
    configured: !!s.VIETQR_ACCOUNT_NO && !!s.VIETQR_BANK_BIN,
  };
}

/** Cấu hình thanh toán hiện hành, đọc từ bảng AppSetting (sửa ở "Tham số hệ thống"). */
export async function paymentConfig() {
  const { getSettings } = await import("@/lib/app-settings");
  return buildPaymentConfig(await getSettings());
}

/** Tất cả mã ứng viên trong nội dung CK (ngân hàng hay chèn tiền tố, dấu chấm, khoảng trắng). */
export function extractTransferCodes(content: string): string[] {
  const compact = content.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const out: string[] = [];
  let from = 0;
  for (;;) {
    const i = compact.indexOf(TRANSFER_PREFIX, from);
    if (i < 0) break;
    const code = compact.slice(i, i + TRANSFER_PREFIX.length + CODE_LEN);
    if (code.length === TRANSFER_PREFIX.length + CODE_LEN) out.push(code);
    from = i + 1;
  }
  return out;
}

export function extractTransferCode(content: string): string | null {
  return extractTransferCodes(content)[0] ?? null;
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** SePay: header `Authorization: Apikey <API_KEY>`. */
export function verifySepay(authHeader: string | null, apiKey: string) {
  if (!apiKey || !authHeader) return false;
  const m = authHeader.match(/^Apikey\s+(.+)$/i);
  return !!m && safeEqual(m[1]!.trim(), apiKey);
}

/** Casso (webhook v1): header `Secure-Token`. */
export function verifyCasso(tokenHeader: string | null, token: string) {
  if (!token || !tokenHeader) return false;
  return safeEqual(tokenHeader.trim(), token);
}

function parseVnDate(s: unknown): Date {
  const str = String(s ?? "").trim();
  // "2026-12-24 11:02:37" (giờ VN) → coi là +07:00
  const m = str.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/);
  if (m) return new Date(`${m[1]}T${m[2]}+07:00`);
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

/**
 * SePay webhook body:
 * { id, gateway, transactionDate, accountNumber, content, transferType: "in"|"out",
 *   transferAmount, referenceCode, description }
 */
export function parseSepay(body: Record<string, unknown>): IncomingBankTxn[] {
  if (String(body.transferType || "in").toLowerCase() !== "in") return [];
  const amount = Number(body.transferAmount || 0);
  if (!body.id || !(amount > 0)) return [];
  return [
    {
      provider: "sepay",
      externalId: String(body.id),
      amount,
      content: String(body.content || body.description || ""),
      accountNo: body.accountNumber ? String(body.accountNumber) : null,
      transactedAt: parseVnDate(body.transactionDate),
      raw: body,
    },
  ];
}

/**
 * Casso webhook v1 body: { error: 0, data: [{ id, tid, description, amount, when, bank_sub_acc_id }] }
 * amount < 0 là tiền ra → bỏ qua.
 */
export function parseCasso(body: Record<string, unknown>): IncomingBankTxn[] {
  const rows = Array.isArray(body.data) ? (body.data as Record<string, unknown>[]) : [];
  return rows
    .filter((r) => Number(r.amount) > 0 && (r.id != null || r.tid != null))
    .map((r) => ({
      provider: "casso" as const,
      externalId: String(r.id ?? r.tid),
      amount: Number(r.amount),
      content: String(r.description || ""),
      accountNo: r.bank_sub_acc_id ? String(r.bank_sub_acc_id) : r.subAccId ? String(r.subAccId) : null,
      transactedAt: parseVnDate(r.when),
      raw: r,
    }));
}
