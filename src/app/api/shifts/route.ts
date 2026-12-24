import { NextRequest } from "next/server";
import { requireAccess, siteScope } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { openShiftOf, shiftTotals } from "@/domain/shifts";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** RBAC-3: ca hiện tại của tôi + quầy được chọn + ca gần đây trong phạm vi. */
export async function GET(req: NextRequest) {
  const { actor, error, access } = await requireAccess(req, ["admin", "cashier"], "shift.open_close");
  if (error) return error;
  const siteIds = await siteScope(req, actor!, access, "Shift");
  const [current, counters, recent] = await Promise.all([
    openShiftOf(actor!.id),
    prisma.counter.findMany({
      where: { active: true, ...(siteIds ? { siteId: { in: siteIds } } : {}) },
      include: { site: { select: { id: true, name: true } } },
      orderBy: [{ siteId: "asc" }, { code: "asc" }],
    }),
    prisma.shift.findMany({
      where: {
        ...(actor!.role === "admin" ? {} : { cashierId: actor!.id }),
        ...(siteIds ? { siteId: { in: siteIds } } : {}),
      },
      include: { counter: true, site: { select: { id: true, name: true } }, cashier: { select: { name: true } } },
      orderBy: { openedAt: "desc" },
      take: 20,
    }),
  ]);
  const totals = current ? await shiftTotals(current.id) : null;
  return ok({ ok: true, current, totals, counters, recent });
}

/** Mở ca tại một quầy thuộc phạm vi site của thu ngân. */
export async function POST(req: NextRequest) {
  const { actor, error, access } = await requireAccess(req, ["admin", "cashier"], "shift.open_close");
  if (error) return error;
  const body = await readJson(req);
  const counterId = String(body.counterId || "");
  const counter = await prisma.counter.findUnique({ where: { id: counterId } });
  if (!counter || !counter.active) return fail("Quầy không tồn tại hoặc đã ngừng dùng");
  const siteIds = await siteScope(req, actor!, access, "Shift");
  if (siteIds && !siteIds.includes(counter.siteId)) {
    return fail("Quầy ngoài phạm vi địa điểm phụ trách", 403);
  }
  const existing = await openShiftOf(actor!.id);
  if (existing) return fail(`Đang có ca mở tại ${existing.counter.name} — đóng ca cũ trước khi mở ca mới`);
  const openingCash = Math.max(0, Math.round(Number(body.openingCash || 0)));
  const shift = await prisma.shift.create({
    data: { counterId: counter.id, siteId: counter.siteId, cashierId: actor!.id, openingCash },
    include: { counter: true, site: true },
  });
  await writeAudit({ actor, action: "shift_open", entity: "Shift", entityId: shift.id, ip: clientIp(req), detail: { counter: counter.name, openingCash } });
  return ok({ ok: true, shift });
}
