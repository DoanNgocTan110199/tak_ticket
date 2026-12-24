import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { actor, error } = await requireRoles(req, ["admin", "agent"]);
  if (error) return error;
  const items =
    actor!.role === "agent" && actor!.agentId
      ? await prisma.agent.findMany({ where: { id: actor!.agentId } })
      : await prisma.agent.findMany({ orderBy: { name: "asc" } });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin"]);
  if (error) return error;
  const body = await readJson(req);
  const code = String(body.code || "").trim().toUpperCase();
  if (!code) return fail("code bắt buộc");
  const item = await prisma.agent.upsert({
    where: { code },
    create: {
      code,
      name: String(body.name || code),
      contact: body.contact ? String(body.contact) : null,
      status: String(body.status || "pending"),
      creditLimit: Number(body.creditLimit ?? 0),
      discountPercent: Number(body.discountPercent ?? 0),
    },
    update: {
      name: String(body.name || code),
      contact: body.contact === undefined ? undefined : body.contact ? String(body.contact) : null,
      status: String(body.status || "pending"),
      creditLimit: Number(body.creditLimit ?? 0),
      discountPercent: Number(body.discountPercent ?? 0),
    },
  });
  return ok({ ok: true, item });
}

export async function DELETE(req: NextRequest) {
  const { actor, error } = await requireRoles(req, ["admin"]);
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id bắt buộc");
  const agent = await prisma.agent.findUnique({ where: { id }, include: { _count: { select: { orders: true } } } });
  if (!agent) return fail("Không tìm thấy đại lý", 404);
  if (agent._count.orders > 0) {
    return fail("Đại lý đã có đơn hàng nên không thể xóa. Hãy chuyển trạng thái sang Tạm khóa.", 409);
  }
  await prisma.user.updateMany({ where: { agentId: id }, data: { agentId: null } });
  await prisma.agent.delete({ where: { id } });
  await writeAudit({ actor, action: "delete", entity: "Agent", entityId: id, ip: clientIp(req) });
  return ok({ ok: true });
}
