import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { actor, error } = await requireRoles(req, ["admin", "agent"]);
  if (error) return error;
  const items =
    actor!.role === "agent" && actor!.agentId
      ? await prisma.agent.findMany({ where: { id: actor!.agentId } })
      : await prisma.agent.findMany({ orderBy: { name: "asc" } });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin"]);
  if (error) return error;
  const body = await readJson(req);
  const code = String(body.code || "").trim().toUpperCase();
  if (!code) return fail("code bắt buộc");
  const item = await prisma.agent.upsert({
    where: { code },
    create: {
      code,
      name: String(body.name || code),
      contact: body.contact ? String(body.contact) : null,
      status: String(body.status || "pending"),
      creditLimit: Number(body.creditLimit ?? 0),
      discountPercent: Number(body.discountPercent ?? 0),
    },
    update: {
      name: String(body.name || code),
      contact: body.contact ? String(body.contact) : null,
      status: String(body.status || "pending"),
      creditLimit: Number(body.creditLimit ?? 0),
      discountPercent: Number(body.discountPercent ?? 0),
    },
  });
  return ok({ ok: true, item });
}
