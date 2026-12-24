import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { effectivePermissions } from "@/lib/rbac/roles-admin";
import { fail, ok } from "@/lib/json";

/** RBAC-6: permission hiệu lực của một user. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { error } = await requireAccess(req, ["admin"], "role.manage");
  if (error) return error;
  const { id } = await ctx.params;
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, username: true, name: true, role: true, active: true },
  });
  if (!user) return fail("Không tìm thấy tài khoản", 404);
  const assignments = await prisma.userRole.findMany({
    where: { userId: id },
    include: { role: { select: { id: true, code: true, name: true, isSystem: true } } },
  });
  return ok({
    user,
    permissions: await effectivePermissions(id),
    assignments: assignments.map((a) => ({
      id: a.id, role: a.role, siteId: a.siteId, counterId: a.counterId, laneId: a.laneId,
    })),
  });
}
