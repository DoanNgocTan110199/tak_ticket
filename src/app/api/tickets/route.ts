import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { actor, error } = await requireRoles(req, ["admin", "cashier", "operator", "agent", "customer"]);
  if (error) return error;
  const q = req.nextUrl.searchParams.get("q")?.trim().toUpperCase();
  const where =
    actor!.role === "customer" && actor!.customerId
      ? { customerId: actor!.customerId }
      : actor!.role === "agent" && actor!.agentId
        ? { order: { agentId: actor!.agentId } }
        : q
          ? { ticketCode: { contains: q } }
          : {};
  const items = await prisma.ticket.findMany({
    where: q && actor!.role !== "customer" ? { ticketCode: { contains: q } } : where,
    include: { product: true, order: true, usages: { take: 5, orderBy: { at: "desc" } } },
    orderBy: { issuedAt: "desc" },
    take: 80,
  });
  return ok({ items });
}
