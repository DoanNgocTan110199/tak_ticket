import { NextRequest } from "next/server";
import { requireRoles } from "@/lib/api-auth";
import { sendNotification } from "@/domain/notify";
import { fail, ok, readJson } from "@/lib/json";

export async function POST(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech"]);
  if (error) return error;
  const body = await readJson(req);
  const to = String(body.to || "");
  if (!to) return fail("to bắt buộc");
  const row = await sendNotification({
    channel: body.channel === "sms" ? "sms" : "email",
    to,
    subject: body.subject ? String(body.subject) : "TAK Ticket test",
    body: String(body.body || "Test notification"),
  });
  return ok({ ok: true, notification: row });
}
