import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { refundTicket } from "@/domain/exceptions";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier"], "ticket.refund.request");
  if (error) return error;
  const { code } = await ctx.params;
  const body = await readJson(req);
  const result = await refundTicket({
    ticketCode: code,
    reason: body.reason ? String(body.reason) : undefined,
    actorId: actor!.id,
  });
  if (!result.ok) return fail(result.error);
  await writeAudit({ actor, action: "refund", entity: "Ticket", entityId: code, ip: clientIp(req) });
  return ok({ ok: true, refund: result.refund });
}
