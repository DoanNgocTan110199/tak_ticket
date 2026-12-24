import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { afterDeviceMutation } from "@/devices/tag-reader/service";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech", "operator"]);
  if (error) return error;
  const items = await prisma.deviceGate.findMany({ orderBy: { name: "asc" } });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech"]);
  if (error) return error;
  const body = await readJson(req);
  const id = String(body.id || "").trim();
  if (!id) return fail("id bắt buộc");
  const item = await prisma.deviceGate.upsert({
    where: { id },
    create: {
      id,
      name: String(body.name || id),
      siteId: body.siteId ? String(body.siteId) : null,
      areaCode: body.areaCode ? String(body.areaCode) : null,
      status: Number(body.status ?? 1),
    },
    update: {
      name: String(body.name || id),
      siteId: body.siteId ? String(body.siteId) : null,
      areaCode: body.areaCode ? String(body.areaCode) : null,
      status: Number(body.status ?? 1),
    },
  });
  await afterDeviceMutation();
  return ok({ ok: true, item });
}

export async function DELETE(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech"]);
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id bắt buộc");
  await prisma.deviceLane.updateMany({ where: { gateId: id }, data: { gateId: null } });
  await prisma.deviceGate.delete({ where: { id } });
  await afterDeviceMutation();
  return ok({ ok: true });
}
