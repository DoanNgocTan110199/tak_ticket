import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireAccess } from "@/lib/rbac/policy";
import { afterDeviceMutation } from "@/devices/tag-reader/service";
import { fail, ok, readJson } from "@/lib/json";
import { writeAudit, clientIp } from "@/lib/audit";

export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin", "tech", "operator", "cashier"], "device.view");
  if (error) return error;
  const items = await prisma.deviceLane.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "tech"], "device.manage");
  if (error) return error;
  const body = await readJson(req);
  const id = String(body.id || "").trim();
  if (!id) return fail("id bắt buộc");
  const data = {
    name: String(body.name || id),
    gateId: body.gateId ? String(body.gateId) : null,
    laneType: Number(body.laneType ?? 1),
    laneKind: String(body.laneKind || "pedestrian"),
    controllerDeviceId: body.controllerDeviceId ? String(body.controllerDeviceId) : null,
    reader: body.reader != null ? String(body.reader) : null,
    door: Number(body.door ?? 0),
    faceBoxId: body.faceBoxId ? String(body.faceBoxId) : null,
    status: Number(body.status ?? 1),
    sortOrder: Number(body.sortOrder ?? 0),
  };
  const before = await prisma.deviceLane.findUnique({ where: { id } }).catch(() => null);
  const item = await prisma.deviceLane.upsert({ where: { id }, create: { id, ...data }, update: data });
  await writeAudit({ actor, action: before ? "devicelane_update" : "devicelane_create", entity: "DeviceLane", entityId: id, ip: clientIp(req), detail: { before, after: item } }).catch(() => undefined);
  await afterDeviceMutation();
  return ok({ ok: true, item });
}

export async function DELETE(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "tech"], "device.manage");
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id bắt buộc");
  const before = await prisma.deviceLane.findUnique({ where: { id } }).catch(() => null);
  await prisma.deviceLane.delete({ where: { id } });
  await writeAudit({ actor, action: "devicelane_delete", entity: "DeviceLane", entityId: id, ip: clientIp(req), detail: { before } }).catch(() => undefined);
  await afterDeviceMutation();
  return ok({ ok: true });
}
