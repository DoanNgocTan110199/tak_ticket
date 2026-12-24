import { NextRequest, NextResponse } from "next/server";
import { paymentConfig, parseSepay, verifySepay } from "@/integrations/bank-webhook";
import { ingestBankTransaction } from "@/domain/payments";
import { logInboundWebhook } from "@/lib/webhook-log";

/** SePay gọi khi có tiền vào. Cấu hình webhook SePay: kiểu chứng thực "API Key", URL .../api/payments/webhook/sepay */
export async function POST(req: NextRequest) {
  const started = Date.now();
  const cfg = await paymentConfig();
  const raw = await req.text();
  const respond = async (status: number, body: Record<string, unknown>, summary: string, error?: string) => {
    await logInboundWebhook({ endpoint: "/api/payments/webhook/sepay", status, started, summary, request: raw, response: body, error });
    return NextResponse.json(body, { status });
  };

  if (!cfg.sepayApiKey) return respond(503, { success: false, message: "SePay webhook chưa cấu hình" }, "not configured");
  if (!verifySepay(req.headers.get("authorization"), cfg.sepayApiKey)) {
    return respond(401, { success: false, message: "unauthorized" }, "bad api key");
  }
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return respond(400, { success: false, message: "invalid json" }, "invalid json");
  }
  try {
    const results = [];
    for (const txn of parseSepay(body)) results.push(await ingestBankTransaction(txn));
    const summary = results.map((r) => ("status" in r ? r.status : r.ok ? "ok" : "error")).join(",") || "skipped";
    return respond(200, { success: true }, `sepay ${body.id ?? ""}: ${summary}`);
  } catch (e) {
    // 5xx để SePay gửi lại; chống trùng theo (provider, id) nên gửi lại an toàn
    return respond(500, { success: false }, "error", e instanceof Error ? e.message : String(e));
  }
}
