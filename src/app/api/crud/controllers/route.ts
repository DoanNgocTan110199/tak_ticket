import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { afterDeviceMutation } from "@/devices/tag-reader/service";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech"]);
  if (error) return error;
  const items = await prisma.deviceController.findMany({ orderBy: { name: "asc" } });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech"]);
  if (error) return error;
  const body = await readJson(req);
  const id = String(body.id || "").trim();
  const ipAddress = String(body.ipAddress || "").trim();
  if (!id || !ipAddress) return fail("id và ipAddress bắt buộc");
  const data = {
    name: String(body.name || id),
    ipAddress,
    port: Number(body.port ?? 8000),
    serialNo: body.serialNo ? String(body.serialNo) : null,
    deviceType: String(body.deviceType || "TAK.01"),
    oemCode: Number(body.oemCode ?? 23456),
    status: Number(body.status ?? 1),
  };
  const item = await prisma.deviceController.upsert({ where: { id }, create: { id, ...data }, update: data });
  await afterDeviceMutation();
  return ok({ ok: true, item });
}

export async function DELETE(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech"]);
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id bắt buộc");
  await prisma.deviceController.delete({ where: { id } });
  await afterDeviceMutation();
  return ok({ ok: true });
}
