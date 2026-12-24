import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireAccess } from "@/lib/rbac/policy";
import { afterDeviceMutation } from "@/devices/tag-reader/service";
import { fail, ok, readJson } from "@/lib/json";
import { writeAudit, clientIp } from "@/lib/audit";

export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin", "tech", "operator"], "device.view");
  if (error) return error;
  const items = await prisma.deviceGate.findMany({ orderBy: { name: "asc" } });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "tech"], "device.manage");
  if (error) return error;
  const body = await readJson(req);
  const id = String(body.id || "").trim();
  if (!id) return fail("id bắt buộc");
  const before = await prisma.deviceGate.findUnique({ where: { id } }).catch(() => null);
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
  await writeAudit({ actor, action: before ? "devicegate_update" : "devicegate_create", entity: "DeviceGate", entityId: id, ip: clientIp(req), detail: { before, after: item } }).catch(() => undefined);
  await afterDeviceMutation();
  return ok({ ok: true, item });
}

export async function DELETE(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "tech"], "device.manage");
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id bắt buộc");
  const before = await prisma.deviceGate.findUnique({ where: { id } }).catch(() => null);
  await prisma.deviceLane.updateMany({ where: { gateId: id }, data: { gateId: null } });
  await prisma.deviceGate.delete({ where: { id } });
  await writeAudit({ actor, action: "devicegate_delete", entity: "DeviceGate", entityId: id, ip: clientIp(req), detail: { before } }).catch(() => undefined);
  await afterDeviceMutation();
  return ok({ ok: true });
}
