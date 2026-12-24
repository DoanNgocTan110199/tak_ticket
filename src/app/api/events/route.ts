import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireAccess } from "@/lib/rbac/policy";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin", "operator", "tech", "cashier"], "ticket.view");
  if (error) return error;
  const items = await prisma.accessEvent.findMany({ orderBy: { at: "desc" }, take: 80 });
  return ok({ items });
}
