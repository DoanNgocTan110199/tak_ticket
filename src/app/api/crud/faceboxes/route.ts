import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireAccess } from "@/lib/rbac/policy";
import { afterDeviceMutation } from "@/devices/tag-reader/service";
import { fail, ok, readJson } from "@/lib/json";
import { writeAudit, clientIp } from "@/lib/audit";

export async function GET(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "tech", "operator"], "device.view");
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
  const { actor, error } = await requireAccess(req, ["admin", "tech"], "device.manage");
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
  const before = await prisma.deviceFaceBox.findUnique({ where: { id } }).catch(() => null);
  const item = await prisma.deviceFaceBox.upsert({ where: { id }, create: { id, ...data }, update: data });
  await writeAudit({ actor, action: before ? "devicefacebox_update" : "devicefacebox_create", entity: "DeviceFaceBox", entityId: id, ip: clientIp(req), detail: { before, after: item } }).catch(() => undefined);
  await afterDeviceMutation();
  return ok({ ok: true, item });
}

export async function DELETE(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "tech"], "device.manage");
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id bắt buộc");
  const before = await prisma.deviceFaceBox.findUnique({ where: { id } }).catch(() => null);
  await prisma.deviceFaceBox.delete({ where: { id } });
  await writeAudit({ actor, action: "devicefacebox_delete", entity: "DeviceFaceBox", entityId: id, ip: clientIp(req), detail: { before } }).catch(() => undefined);
  await afterDeviceMutation();
  return ok({ ok: true });
}
