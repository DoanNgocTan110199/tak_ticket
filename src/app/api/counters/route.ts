import { NextRequest } from "next/server";
import { requireAccess, siteScope, assertSiteAllowed } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** RBAC-3: danh sách quầy trong phạm vi; tạo quầy cần counter.manage (admin/quản lý điểm). */
export async function GET(req: NextRequest) {
  const { actor, error, access } = await requireAccess(req, ["admin", "cashier"], "shift.open_close");
  if (error) return error;
  const siteIds = await siteScope(req, actor!, access, "Counter");
  const items = await prisma.counter.findMany({
    where: siteIds ? { siteId: { in: siteIds } } : {},
    include: { site: { select: { id: true, name: true } } },
    orderBy: [{ siteId: "asc" }, { code: "asc" }],
  });
  return ok({ ok: true, items });
}

export async function POST(req: NextRequest) {
  const { actor, error, access } = await requireAccess(req, ["admin"], "counter.manage");
  if (error) return error;
  const body = await readJson(req);
  const siteId = String(body.siteId || actor!.siteId || "");
  const name = String(body.name || "").trim();
  if (!siteId || !name) return fail("Cần địa điểm và tên quầy");
  const scopeError = await assertSiteAllowed(req, actor!, access, siteId, "Counter");
  if (scopeError) return scopeError;
  if (!(await prisma.site.findUnique({ where: { id: siteId }, select: { id: true } }))) return fail("Địa điểm không tồn tại");
  const count = await prisma.counter.count({ where: { siteId } });
  const code = String(body.code || `Q${count + 1}`).trim().toUpperCase();
  const counter = await prisma.counter.create({ data: { siteId, code, name } }).catch(() => null);
  if (!counter) return fail("Mã quầy đã tồn tại tại địa điểm này");
  await writeAudit({ actor, action: "create", entity: "Counter", entityId: counter.id, ip: clientIp(req), detail: { siteId, code, name } });
  return ok({ ok: true, counter });
}
