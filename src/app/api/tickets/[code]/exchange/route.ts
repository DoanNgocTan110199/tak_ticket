import { NextRequest } from "next/server";
import { requireRoles } from "@/lib/api-auth";
import { exchangeTicket } from "@/domain/exceptions";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { actor, error } = await requireRoles(req, ["admin", "cashier"]);
  if (error) return error;
  const { code } = await ctx.params;
  const body = await readJson(req);
  const newProductId = String(body.newProductId || "");
  if (!newProductId) return fail("newProductId bắt buộc");
  const result = await exchangeTicket({ oldCode: code, newProductId });
  if (!result.ok) return fail(result.error);
  await writeAudit({ actor, action: "exchange", entity: "Ticket", entityId: code, ip: clientIp(req) });
  return ok({ ok: true, extra: result.extra, newTicket: result.newTicket });
}
