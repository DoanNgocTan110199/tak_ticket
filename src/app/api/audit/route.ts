import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin", "tech"], "audit.view");
  if (error) return error;
  const items = await prisma.auditLog.findMany({
    include: { user: { select: { username: true, name: true } } },
    orderBy: { at: "desc" },
    take: 80,
  });
  return ok({ items });
}
