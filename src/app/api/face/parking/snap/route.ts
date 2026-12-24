import { NextRequest, NextResponse } from "next/server";
import { handleFaceAccess } from "@/domain/gate-access";
import { parseFaceBoxBody, summarizeFacePayload } from "@/lib/facebox-body";
import { markFaceBoxSeenFromPayload } from "@/lib/facebox-presence";
import { prisma } from "@/lib/db";

export async function POST(req: NextRequest) {
  const started = Date.now();
  const body = await parseFaceBoxBody(req);
  markFaceBoxSeenFromPayload(body);
  const summary = summarizeFacePayload(body);
  const result = await handleFaceAccess(body);
  await prisma.webhookCallLog.create({
    data: {
      direction: "inbound",
      endpoint: "/api/face/parking/snap",
      statusCode: result.ok ? 200 : 400,
      durationMs: Date.now() - started,
      summary: String(summary.deviceId || ""),
      requestBody: JSON.stringify(summary),
      responseBody: JSON.stringify(result).slice(0, 2000),
    },
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
