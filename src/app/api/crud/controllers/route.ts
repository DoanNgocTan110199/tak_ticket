import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireAccess } from "@/lib/rbac/policy";
import { afterDeviceMutation } from "@/devices/tag-reader/service";
import { fail, ok, readJson } from "@/lib/json";
import { writeAudit, clientIp } from "@/lib/audit";

export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin", "tech"], "device.manage");
  if (error) return error;
  const items = await prisma.deviceController.findMany({ orderBy: { name: "asc" } });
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
    port: Number(body.port ?? 8000),
    serialNo: body.serialNo ? String(body.serialNo) : null,
    deviceType: String(body.deviceType || "TAK.01"),
    oemCode: Number(body.oemCode ?? 23456),
    status: Number(body.status ?? 1),
  };
  const before = await prisma.deviceController.findUnique({ where: { id } }).catch(() => null);
  const item = await prisma.deviceController.upsert({ where: { id }, create: { id, ...data }, update: data });
  await writeAudit({ actor, action: before ? "devicecontroller_update" : "devicecontroller_create", entity: "DeviceController", entityId: id, ip: clientIp(req), detail: { before, after: item } }).catch(() => undefined);
  await afterDeviceMutation();
  return ok({ ok: true, item });
}

export async function DELETE(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "tech"], "device.manage");
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id bắt buộc");
  const before = await prisma.deviceController.findUnique({ where: { id } }).catch(() => null);
  await prisma.deviceController.delete({ where: { id } });
  await writeAudit({ actor, action: "devicecontroller_delete", entity: "DeviceController", entityId: id, ip: clientIp(req), detail: { before } }).catch(() => undefined);
  await afterDeviceMutation();
  return ok({ ok: true });
}
