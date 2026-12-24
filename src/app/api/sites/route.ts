import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "cashier", "tech", "operator", "agent"]);
  if (error) return error;
  const items = await prisma.site.findMany({ orderBy: { name: "asc" } });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "site.manage");
  if (error) return error;
  const body = await readJson(req);
  const name = String(body.name || "").trim();
  if (!name) return fail("name bắt buộc");
  const item = body.id
    ? await prisma.site.upsert({
        where: { id: String(body.id) },
        create: { id: String(body.id), name, timezone: String(body.timezone || "Asia/Ho_Chi_Minh"), status: Number(body.status ?? 1) },
        update: { name, timezone: String(body.timezone || "Asia/Ho_Chi_Minh"), status: Number(body.status ?? 1) },
      })
    : await prisma.site.create({
        data: { name, timezone: String(body.timezone || "Asia/Ho_Chi_Minh"), status: Number(body.status ?? 1) },
      });
  await writeAudit({ actor, action: "upsert", entity: "Site", entityId: item.id, ip: clientIp(req) });
  return ok({ ok: true, item });
}
