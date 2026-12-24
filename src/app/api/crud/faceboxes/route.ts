import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { afterDeviceMutation } from "@/devices/tag-reader/service";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { actor, error } = await requireRoles(req, ["admin", "tech", "operator"]);
  if (error) return error;
  const items = await prisma.deviceFaceBox.findMany({ orderBy: { name: "asc" } });
  if (actor!.role === "operator") {
    return ok({
      items: items.map((b) => ({ id: b.id, name: b.name, deviceId: b.deviceId, status: b.status })),
    });
  }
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
    port: Number(body.port ?? 80),
    username: String(body.username || "admin"),
    password: String(body.password ?? ""),
    deviceId: body.deviceId ? String(body.deviceId) : id,
    status: Number(body.status ?? 1),
  };
  const item = await prisma.deviceFaceBox.upsert({ where: { id }, create: { id, ...data }, update: data });
  await afterDeviceMutation();
  return ok({ ok: true, item });
}

export async function DELETE(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech"]);
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id bắt buộc");
  await prisma.deviceFaceBox.delete({ where: { id } });
  await afterDeviceMutation();
  return ok({ ok: true });
}
