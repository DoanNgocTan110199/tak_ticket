import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "cashier", "agent", "operator", "customer", "tech"]);
  if (error) return error;
  const items = await prisma.ticketProduct.findMany({ include: { prices: true }, orderBy: { name: "asc" } });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { actor, error } = await requireRoles(req, ["admin"]);
  if (error) return error;
  const body = await readJson(req);
  const code = String(body.code || "").trim().toUpperCase();
  if (!code) return fail("code bắt buộc");
  const data = {
    name: String(body.name || code),
    kind: String(body.kind || "single"),
    maxUses: Number(body.maxUses ?? 1),
    validDays: Number(body.validDays ?? 1),
    allowReentry: Boolean(body.allowReentry),
    price: Number(body.price ?? 0),
    capacityPerSlot: Number(body.capacityPerSlot ?? 0),
    allowedGateIds: typeof body.allowedGateIds === "string" ? body.allowedGateIds : JSON.stringify(body.allowedGateIds || []),
    active: body.active === false ? false : true,
    siteId: body.siteId ? String(body.siteId) : null,
  };
  const item = await prisma.ticketProduct.upsert({
    where: { code },
    create: { code, ...data },
    update: data,
  });
  await writeAudit({ actor, action: "upsert", entity: "TicketProduct", entityId: item.id, ip: clientIp(req) });
  return ok({ ok: true, item });
}
