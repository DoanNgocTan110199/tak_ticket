import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { customerCode } from "@/lib/ids";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "cashier", "operator"]);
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
  const { error } = await requireRoles(req, ["admin", "cashier"]);
  if (error) return error;
  const body = await readJson(req);
  const name = String(body.name || "").trim();
  if (!name) return fail("name bắt buộc");
  const code = String(body.code || customerCode());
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
      memberActive: body.memberActive === false ? false : true,
      cardCode: body.cardCode ? String(body.cardCode) : null,
    },
  });
  return ok({ ok: true, item });
}
