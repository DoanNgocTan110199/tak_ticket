import { prisma } from "@/lib/db";
import { ok } from "@/lib/json";

export async function GET() {
  const items = await prisma.ticketProduct.findMany({
    where: { active: true },
    select: { id: true, code: true, name: true, kind: true, price: true, maxUses: true, validDays: true },
    orderBy: { name: "asc" },
  });
  return ok({ items });
}
