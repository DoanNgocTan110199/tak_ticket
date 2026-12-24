import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { fail, ok, readJson } from "@/lib/json";
import { writeAudit, clientIp } from "@/lib/audit";

export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin", "cashier"], "voucher.view");
  if (error) return error;
  const items = await prisma.voucher.findMany({ orderBy: { code: "asc" } });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "voucher.manage");
  if (error) return error;
  const body = await readJson(req);
  const code = String(body.code || "").trim().toUpperCase();
  if (!code) return fail("code bắt buộc");
  const before = await prisma.voucher.findUnique({ where: { code } }).catch(() => null);
  const item = await prisma.voucher.upsert({
    where: { code },
    create: {
      code,
      discountType: String(body.discountType || "percent"),
      discountValue: Number(body.discountValue ?? 0),
      maxUses: Number(body.maxUses ?? 0),
      minOrder: Number(body.minOrder ?? 0),
      validFrom: body.validFrom ? new Date(String(body.validFrom)) : null,
      validTo: body.validTo ? new Date(String(body.validTo)) : null,
      active: body.active === false ? false : true,
    },
    update: {
      discountType: String(body.discountType || "percent"),
      discountValue: Number(body.discountValue ?? 0),
      maxUses: Number(body.maxUses ?? 0),
      minOrder: Number(body.minOrder ?? 0),
      active: body.active === false ? false : true,
    },
  });
  await writeAudit({ actor, action: before ? "voucher_update" : "voucher_create", entity: "Voucher", entityId: item.id, ip: clientIp(req), detail: { before, after: item } }).catch(() => undefined);
  return ok({ ok: true, item });
}
