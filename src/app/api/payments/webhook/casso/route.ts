import { NextRequest, NextResponse } from "next/server";
import { parseCasso, paymentConfig, verifyCasso } from "@/integrations/bank-webhook";
import { ingestBankTransaction } from "@/domain/payments";
import { logInboundWebhook } from "@/lib/webhook-log";

/** Casso webhook (v1, header Secure-Token). URL .../api/payments/webhook/casso */
export async function POST(req: NextRequest) {
  const started = Date.now();
  const cfg = await paymentConfig();
  const raw = await req.text();
  const respond = async (status: number, body: Record<string, unknown>, summary: string, error?: string) => {
    await logInboundWebhook({ endpoint: "/api/payments/webhook/casso", status, started, summary, request: raw, response: body, error });
    return NextResponse.json(body, { status });
  };

  if (!cfg.cassoSecureToken) return respond(503, { error: 1, message: "Casso webhook chưa cấu hình" }, "not configured");
  if (!verifyCasso(req.headers.get("secure-token"), cfg.cassoSecureToken)) {
    return respond(401, { error: 1, message: "unauthorized" }, "bad secure token");
  }
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return respond(400, { error: 1, message: "invalid json" }, "invalid json");
  }
  try {
    const results = [];
    for (const txn of parseCasso(body)) results.push(await ingestBankTransaction(txn));
    const summary = results.map((r) => ("status" in r ? r.status : r.ok ? "ok" : "error")).join(",") || "skipped";
    return respond(200, { error: 0 }, `casso: ${summary}`);
  } catch (e) {
    return respond(500, { error: 1 }, "error", e instanceof Error ? e.message : String(e));
  }
}
