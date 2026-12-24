import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { loadDevicesConfig } from "@/lib/config";
import { getTakConnectionById } from "@/devices/tak/connection";
import { getFaceBoxLastSeen } from "@/lib/facebox-presence";
import { prisma } from "@/lib/db";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin", "tech", "operator"], "device.view");
  if (error) return error;
  const cfg = loadDevicesConfig();
  const controllers = (cfg.takControllers || []).map((c) => ({
    id: c.id,
    host: c.host,
    port: c.port,
    connected: getTakConnectionById(c.id)?.connected ?? false,
  }));
  const boxes = await prisma.deviceFaceBox.findMany();
  const faceboxes = boxes.map((b) => ({
    id: b.id,
    name: b.name,
    lastSeen: getFaceBoxLastSeen([b.id, b.deviceId]),
  }));
  return ok({ simulate: cfg.simulateDevices, controllers, faceboxes, gates: cfg.gates.length });
}
