import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireRoles } from "@/lib/api-auth";
import { afterDeviceMutation } from "@/devices/tag-reader/service";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech", "operator", "cashier"]);
  if (error) return error;
  const items = await prisma.deviceLane.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech"]);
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
  const item = await prisma.deviceLane.upsert({ where: { id }, create: { id, ...data }, update: data });
  await afterDeviceMutation();
  return ok({ ok: true, item });
}

export async function DELETE(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech"]);
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id bắt buộc");
  await prisma.deviceLane.delete({ where: { id } });
  await afterDeviceMutation();
  return ok({ ok: true });
}
