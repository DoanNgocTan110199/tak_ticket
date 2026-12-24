import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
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
  const { actor, error } = await requireAccess(req, ["admin"], "product.manage");
  if (error) return error;
  const body = await readJson(req);
  const code = String(body.code || "").trim().toUpperCase();
  if (!code) return fail("code bắt buộc");
  const existing = await prisma.ticketProduct.findUnique({ where: { code } });
  const has = (k: string) => body[k] !== undefined;
  // Khi cập nhật: trường không gửi lên sẽ giữ nguyên giá trị hiện có
  const data = {
    name: String(body.name || existing?.name || code),
    kind: String(body.kind || existing?.kind || "single"),
    maxUses: Number(body.maxUses ?? existing?.maxUses ?? 1),
    validDays: Number(body.validDays ?? existing?.validDays ?? 1),
    allowReentry: has("allowReentry") ? Boolean(body.allowReentry) : (existing?.allowReentry ?? false),
    price: Number(body.price ?? existing?.price ?? 0),
    capacityPerSlot: Number(body.capacityPerSlot ?? existing?.capacityPerSlot ?? 0),
    allowedGateIds: has("allowedGateIds")
      ? typeof body.allowedGateIds === "string"
        ? body.allowedGateIds
        : JSON.stringify(body.allowedGateIds || [])
      : (existing?.allowedGateIds ?? "[]"),
    active: has("active") ? body.active !== false && body.active !== "false" : (existing?.active ?? true),
    siteId: has("siteId") ? (body.siteId ? String(body.siteId) : null) : (existing?.siteId ?? null),
  };
  const item = await prisma.ticketProduct.upsert({
    where: { code },
    create: { code, ...data },
    update: data,
  });
  await writeAudit({ actor, action: "upsert", entity: "TicketProduct", entityId: item.id, ip: clientIp(req) });
  return ok({ ok: true, item });
}

export async function DELETE(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "product.manage");
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id bắt buộc");
  const product = await prisma.ticketProduct.findUnique({
    where: { id },
    include: { _count: { select: { items: true, tickets: true } } },
  });
  if (!product) return fail("Không tìm thấy sản phẩm", 404);
  // Sản phẩm đã phát sinh đơn/vé thì không xóa cứng để giữ lịch sử → chuyển sang ngừng bán
  if (product._count.items > 0 || product._count.tickets > 0) {
    await prisma.ticketProduct.update({ where: { id }, data: { active: false } });
    await writeAudit({ actor, action: "deactivate", entity: "TicketProduct", entityId: id, ip: clientIp(req) });
    return ok({ ok: true, deactivated: true, message: "Sản phẩm đã có đơn/vé phát sinh nên được chuyển sang Ngừng bán" });
  }
  await prisma.ticketProduct.delete({ where: { id } });
  await writeAudit({ actor, action: "delete", entity: "TicketProduct", entityId: id, ip: clientIp(req) });
  return ok({ ok: true });
}
