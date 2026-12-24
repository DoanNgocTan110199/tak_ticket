import { prisma } from "@/lib/db";

export async function logInboundWebhook(input: {
  endpoint: string;
  status: number;
  started: number;
  summary: string;
  request: string;
  response: unknown;
  error?: string;
}) {
  await prisma.webhookCallLog
    .create({
      data: {
        direction: "inbound",
        endpoint: input.endpoint,
        method: "POST",
        statusCode: input.status,
        durationMs: Date.now() - input.started,
        summary: input.summary.slice(0, 500),
        requestBody: input.request.slice(0, 8000),
        responseBody: JSON.stringify(input.response).slice(0, 2000),
        error: input.error ?? null,
      },
    })
    .catch(() => null);
}
