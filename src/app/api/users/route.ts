import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin"], "user.manage");
  if (error) return error;
  const items = await prisma.user.findMany({
    select: { id: true, username: true, name: true, role: true, siteId: true, agentId: true, active: true, mfaEnabled: true },
    orderBy: { username: "asc" },
  });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "user.manage");
  if (error) return error;
  const body = await readJson(req);
  const username = String(body.username || "").trim();
  const name = String(body.name || username);
  const role = String(body.role || "cashier");
  if (!username) return fail("username bắt buộc");
  const password = String(body.password || "");
  const existing = await prisma.user.findUnique({ where: { username } });
  const data = {
    name,
    role,
    siteId: body.siteId ? String(body.siteId) : null,
    agentId: body.agentId ? String(body.agentId) : null,
    customerId: body.customerId ? String(body.customerId) : null,
    mfaEnabled: Boolean(body.mfaEnabled),
    active: body.active === false ? false : true,
  };
  const item =
    existing && !password
      ? await prisma.user.update({ where: { username }, data })
      : existing
        ? await prisma.user.update({
            where: { username },
            data: { ...data, passwordHash: hashPassword(password) },
          })
        : await prisma.user.create({
            data: {
              username,
              passwordHash: hashPassword(password || "123456"),
              ...data,
            },
          });
  await writeAudit({ actor, action: "upsert", entity: "User", entityId: item.id, ip: clientIp(req), detail: { username, role } });
  return ok({
    ok: true,
    item: { id: item.id, username: item.username, name: item.name, role: item.role, active: item.active },
  });
}
