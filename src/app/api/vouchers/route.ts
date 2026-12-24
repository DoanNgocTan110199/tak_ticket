import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "cashier"]);
  if (error) return error;
  const items = await prisma.voucher.findMany({ orderBy: { code: "asc" } });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin"]);
  if (error) return error;
  const body = await readJson(req);
  const code = String(body.code || "").trim().toUpperCase();
  if (!code) return fail("code bắt buộc");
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
  return ok({ ok: true, item });
}
