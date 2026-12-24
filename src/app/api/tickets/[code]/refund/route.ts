import { NextRequest } from "next/server";
import { requireRoles } from "@/lib/api-auth";
import { requirePermission } from "@/lib/rbac/policy";
import { refundTicket } from "@/domain/exceptions";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { actor, error } = await requireRoles(req, ["admin", "cashier"]);
  if (error) return error;
  // RBAC-1 shadow: ghi log lệch quyền mới, chưa chặn (enforce ở RBAC-2)
  const rbac = await requirePermission(req, "ticket.refund.request");
  if (rbac.error) return rbac.error;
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
