import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { forbidden } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import { closeShift } from "@/domain/shifts";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** RBAC-3: đóng ca của chính mình (admin đóng hộ được), chốt chênh lệch tiền mặt. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier"], "shift.open_close");
  if (error) return error;
  const { id } = await ctx.params;
  const shift = await prisma.shift.findUnique({ where: { id }, select: { cashierId: true } });
  if (!shift) return fail("Không tìm thấy ca", 404);
  if (actor!.role !== "admin" && shift.cashierId !== actor!.id) return forbidden("Chỉ đóng được ca của chính mình");
  const body = await readJson(req);
  const countedCash = Math.max(0, Math.round(Number(body.countedCash || 0)));
  const result = await closeShift(id, countedCash, body.note ? String(body.note) : undefined);
  if (!result.ok) return fail(result.error);
  await writeAudit({
    actor, action: "shift_close", entity: "Shift", entityId: id, ip: clientIp(req),
    detail: { expectedCash: result.shift.expectedCash, countedCash, cashDiff: result.shift.cashDiff, qrTotal: result.shift.qrTotal },
  });
  return ok({ ok: true, shift: result.shift, totals: result.totals });
}
