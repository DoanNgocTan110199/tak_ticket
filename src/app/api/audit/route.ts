import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech"]);
  if (error) return error;
  const items = await prisma.auditLog.findMany({
    include: { user: { select: { username: true, name: true } } },
    orderBy: { at: "desc" },
    take: 80,
  });
  return ok({ items });
}
