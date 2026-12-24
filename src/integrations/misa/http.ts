import { prisma } from "@/lib/db";

const SECRET_KEYS = /pass(word)?|access_?code|token|secret|appid|app_id/i;

function mask(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(mask);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEYS.test(k) ? "***" : mask(v)]),
    );
  }
  return value;
}

export class MisaHttpError extends Error {
  constructor(
    message: string,
    public status?: number,
    public body?: string,
  ) {
    super(message);
  }
}

/** POST JSON tới MISA, timeout 20s, ghi WebhookCallLog (đã che thông tin bí mật). */
export async function misaPost<T = unknown>(
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
  summary = "",
): Promise<T> {
  const started = Date.now();
  let status: number | undefined;
  let text = "";
  let error: string | null = null;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    status = res.status;
    text = await res.text();
    if (!res.ok) throw new MisaHttpError(`MISA HTTP ${res.status}`, res.status, text);
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new MisaHttpError("MISA trả về không phải JSON", res.status, text);
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    throw e;
  } finally {
    await prisma.webhookCallLog
      .create({
        data: {
          direction: "outbound",
          endpoint: url,
          method: "POST",
          statusCode: status ?? null,
          durationMs: Date.now() - started,
          summary: summary || null,
          requestBody: JSON.stringify(mask(body)).slice(0, 8000),
          responseBody: text.slice(0, 8000) || null,
          error,
        },
      })
      .catch(() => null);
  }
}

/** MISA hay trả { Success/success, Data/data, ErrorCode/errorCode, Errors } và đôi khi Data là chuỗi JSON. */
export function unwrapMisa(res: unknown): { success: boolean; data: unknown; error: string | null } {
  const r = (res ?? {}) as Record<string, unknown>;
  const success = Boolean(r.Success ?? r.success ?? r.IsSuccess ?? false);
  let data = r.Data ?? r.data ?? null;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      /* giữ nguyên chuỗi */
    }
  }
  const errs = r.Errors ?? r.errors;
  const error = success
    ? null
    : String(r.ErrorCode ?? r.errorCode ?? "") + (errs ? ` ${JSON.stringify(errs)}` : "") || "MISA báo lỗi không rõ";
  return { success, data, error: error?.trim() || (success ? null : "MISA báo lỗi không rõ") };
}
