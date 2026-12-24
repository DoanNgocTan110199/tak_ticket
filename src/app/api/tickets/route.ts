import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireAccess, siteScope } from "@/lib/rbac/policy";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { actor, error, access } = await requireAccess(req, ["admin", "cashier", "operator", "agent", "customer"], "ticket.view");
  if (error) return error;
  const q = req.nextUrl.searchParams.get("q")?.trim().toUpperCase();
  const scope =
    actor!.role === "customer"
      ? { customerId: actor!.customerId ?? "__none__" }
      : actor!.role === "agent"
        ? { order: { agentId: actor!.agentId ?? "__none__" } }
        : {};
  const siteIds = await siteScope(req, actor!, access, "Ticket");
  const siteWhere = siteIds && actor!.role !== "customer" && actor!.role !== "agent" ? { order: { siteId: { in: siteIds } } } : {};
  const items = await prisma.ticket.findMany({
    where: { ...scope, ...siteWhere, ...(q ? { ticketCode: { contains: q } } : {}) },
    include: { product: true, order: true, usages: { take: 5, orderBy: { at: "desc" } } },
    orderBy: { issuedAt: "desc" },
    take: 80,
  });
  return ok({ items });
}
