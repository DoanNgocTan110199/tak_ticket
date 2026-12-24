import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { actor, error } = await requireRoles(req, ["admin", "cashier", "operator", "agent", "customer"]);
  if (error) return error;
  const q = req.nextUrl.searchParams.get("q")?.trim().toUpperCase();
  const scope =
    actor!.role === "customer"
      ? { customerId: actor!.customerId ?? "__none__" }
      : actor!.role === "agent"
        ? { order: { agentId: actor!.agentId ?? "__none__" } }
        : {};
  const items = await prisma.ticket.findMany({
    where: { ...scope, ...(q ? { ticketCode: { contains: q } } : {}) },
    include: { product: true, order: true, usages: { take: 5, orderBy: { at: "desc" } } },
    orderBy: { issuedAt: "desc" },
    take: 80,
  });
  return ok({ items });
}
