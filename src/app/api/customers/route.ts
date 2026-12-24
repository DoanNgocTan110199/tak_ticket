import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { writeAudit, clientIp } from "@/lib/audit";
import { customerCode } from "@/lib/ids";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin", "cashier", "operator"], "customer.view");
  if (error) return error;
  const q = req.nextUrl.searchParams.get("q")?.trim();
  const items = await prisma.customer.findMany({
    where: q
      ? {
          OR: [
            { name: { contains: q } },
            { phone: { contains: q } },
            { code: { contains: q } },
            { memberNo: { contains: q } },
          ],
        }
      : undefined,
    include: { tickets: { take: 5, orderBy: { issuedAt: "desc" } }, orders: { take: 5, orderBy: { createdAt: "desc" } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier"], "customer.manage");
  if (error) return error;
  const body = await readJson(req);
  const name = String(body.name || "").trim();
  if (!name) return fail("name bắt buộc");
  const code = String(body.code || customerCode());
  const before = await prisma.customer.findUnique({ where: { code } }).catch(() => null);
  const item = await prisma.customer.upsert({
    where: { code },
    create: {
      code,
      name,
      phone: body.phone ? String(body.phone) : null,
      email: body.email ? String(body.email) : null,
      memberNo: body.memberNo ? String(body.memberNo) : null,
      memberActive: body.memberActive === false ? false : true,
      cardCode: body.cardCode ? String(body.cardCode) : null,
    },
    update: {
      name,
      phone: body.phone ? String(body.phone) : null,
      email: body.email ? String(body.email) : null,
      memberNo: body.memberNo ? String(body.memberNo) : null,
      // Không gửi memberActive khi cập nhật thì giữ nguyên trạng thái hiện có
      memberActive: body.memberActive === undefined ? undefined : body.memberActive !== false,
      cardCode: body.cardCode ? String(body.cardCode) : null,
    },
  });
  await writeAudit({ actor, action: before ? "customer_update" : "customer_create", entity: "Customer", entityId: item.id, ip: clientIp(req), detail: { code: item.code, before: before ? { name: before.name, memberActive: before.memberActive } : null, after: { name: item.name, memberActive: item.memberActive } } }).catch(() => undefined);
  return ok({ ok: true, item });
}

export async function DELETE(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "customer.delete");
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id bắt buộc");
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: { _count: { select: { orders: true, tickets: true } } },
  });
  if (!customer) return fail("Không tìm thấy khách hàng", 404);
  if (customer._count.orders > 0 || customer._count.tickets > 0) {
    return fail("Khách hàng đã có đơn hàng/vé nên không thể xóa. Hãy sửa thông tin nếu cần.", 409);
  }
  await prisma.user.updateMany({ where: { customerId: id }, data: { customerId: null } });
  await prisma.customer.delete({ where: { id } });
  await writeAudit({ actor, action: "delete", entity: "Customer", entityId: id, ip: clientIp(req) });
  return ok({ ok: true });
}
