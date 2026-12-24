import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { sendNotification } from "@/domain/notify";
import { fail, ok, readJson } from "@/lib/json";
import { writeAudit, clientIp } from "@/lib/audit";

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "tech"], "settings.manage");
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
  await writeAudit({ actor, action: "notify_test_send", entity: "Notification", entityId: row.id, ip: clientIp(req), detail: { channel: row.channel, status: row.status } }).catch(() => undefined);
  return ok({ ok: true, notification: row });
}
