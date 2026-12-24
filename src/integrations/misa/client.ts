import { randomBytes, randomUUID } from "crypto";
import type { MisaConfig } from "./config";
import { MisaHttpError, misaPost, unwrapMisa } from "./http";

type Cached = { token: string; exp: number };
let meinvoiceToken: Cached | null = null;
let amisToken: Cached | null = null;

async function meInvoiceToken(cfg: MisaConfig) {
  if (meinvoiceToken && meinvoiceToken.exp > Date.now()) return meinvoiceToken.token;
  const c = cfg.meinvoice;
  const res = await misaPost(
    c.baseUrl + c.tokenPath,
    { appid: c.appId, taxcode: c.taxCode, username: c.username, password: c.password },
    {},
    "meInvoice auth",
  );
  const u = unwrapMisa(res);
  const token = typeof u.data === "string" ? u.data : ((u.data as Record<string, unknown> | null)?.token as string | undefined);
  if (!u.success || !token) throw new Error(`meInvoice không cấp token: ${u.error ?? "không có token"}`);
  meinvoiceToken = { token, exp: Date.now() + 50 * 60_000 };
  return token;
}

export type PublishResult = { externalId: string; invoiceNo: string | null; lookupCode: string | null; raw: unknown };

/** Phát hành hoá đơn điện tử qua MISA meInvoice. */
export async function meInvoicePublish(cfg: MisaConfig, payload: unknown, refId: string): Promise<PublishResult> {
  if (cfg.mode === "simulate") {
    const no = String(Math.floor(Math.random() * 9_000_000) + 1_000_000);
    return {
      externalId: `SIM-${randomUUID()}`,
      invoiceNo: no,
      lookupCode: randomBytes(5).toString("hex").toUpperCase(),
      raw: { simulated: true, refId },
    };
  }
  const c = cfg.meinvoice;
  if (!c.appId || !c.taxCode || !c.username || !c.password) throw new Error("Chưa cấu hình tài khoản MISA meInvoice");
  const token = await meInvoiceToken(cfg);
  let res: unknown;
  try {
    res = await misaPost(c.baseUrl + c.publishPath, payload, { Authorization: `Bearer ${token}` }, `meInvoice publish ${refId}`);
  } catch (e) {
    if (e instanceof MisaHttpError && e.status === 401) meinvoiceToken = null;
    throw e;
  }
  const u = unwrapMisa(res);
  if (!u.success) throw new Error(`meInvoice từ chối: ${u.error}`);
  const rows = Array.isArray(u.data) ? (u.data as Record<string, unknown>[]) : [u.data as Record<string, unknown>];
  const row = rows.find((r) => r && (r.RefID === refId || r.TransactionID)) ?? rows[0] ?? {};
  if (row.ErrorCode) throw new Error(`meInvoice lỗi ${String(row.ErrorCode)}`);
  const externalId = String(row.TransactionID ?? row.TransactionId ?? "");
  if (!externalId) throw new Error("meInvoice không trả TransactionID");
  return {
    externalId,
    invoiceNo: row.InvNo ? String(row.InvNo) : null,
    lookupCode: row.TransactionID ? String(row.TransactionID) : null,
    raw: res,
  };
}

async function amisAccessToken(cfg: MisaConfig) {
  if (amisToken && amisToken.exp > Date.now()) return amisToken.token;
  const c = cfg.amis;
  const res = await misaPost(
    c.baseUrl + c.connectPath,
    { app_id: c.appId, access_code: c.accessCode, org_company_code: c.orgCompanyCode },
    {},
    "AMIS connect",
  );
  const u = unwrapMisa(res);
  const token = (u.data as Record<string, unknown> | null)?.access_token as string | undefined;
  if (!u.success || !token) throw new Error(`AMIS không cấp access_token: ${u.error ?? "thiếu token"}`);
  amisToken = { token, exp: Date.now() + 20 * 60_000 };
  return token;
}

/** Đẩy chứng từ sang MISA AMIS Kế toán. */
export async function amisSaveVoucher(cfg: MisaConfig, body: unknown, refId: string): Promise<{ externalId: string; raw: unknown }> {
  if (cfg.mode === "simulate") return { externalId: `SIM-${randomUUID()}`, raw: { simulated: true, refId } };
  const c = cfg.amis;
  if (!c.appId || !c.accessCode || !c.orgCompanyCode) throw new Error("Chưa cấu hình kết nối MISA AMIS");
  const token = await amisAccessToken(cfg);
  let res: unknown;
  try {
    res = await misaPost(c.baseUrl + c.savePath, body, { "X-MISA-AccessToken": token }, `AMIS save ${refId}`);
  } catch (e) {
    if (e instanceof MisaHttpError && e.status === 401) amisToken = null;
    throw e;
  }
  const u = unwrapMisa(res);
  if (!u.success) throw new Error(`AMIS từ chối: ${u.error}`);
  const data = u.data as Record<string, unknown> | Record<string, unknown>[] | null;
  const first = Array.isArray(data) ? data[0] : data;
  return { externalId: String(first?.refid ?? first?.org_refid ?? refId), raw: res };
}
