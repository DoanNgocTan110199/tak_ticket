import { prisma } from "@/lib/db";
import { getSimulateDevices } from "@/lib/settings";
import type {
  BarrierConfig,
  CardReaderConfig,
  DevicesConfig,
  FaceBoxConfig,
  GateConfig,
  TakControllerConfig,
} from "@/lib/config-types";

function firstId(raw?: string | null): string | null {
  if (!raw) return null;
  const t = raw.trim();
  if (!t || t === "null" || t === "[]") return null;
  try {
    if (t.startsWith("[")) {
      const arr = JSON.parse(t) as unknown;
      if (Array.isArray(arr) && arr.length) return String(arr[0]);
    }
  } catch {
    /* ignore */
  }
  return t.split(",")[0]?.trim() || null;
}

function faceBoxBaseUrl(ip: string, port: number): string {
  const host = ip.replace(/\/$/, "");
  if (host.startsWith("http://") || host.startsWith("https://")) return host;
  const p = port && port !== 80 ? `:${port}` : "";
  return `http://${host}${p}`;
}

function barrierFromController(
  ctrl: { id: string; ipAddress: string; port: number; deviceType: string } | null,
  reader: string,
): BarrierConfig | null {
  if (!ctrl) return null;
  return {
    id: ctrl.id,
    deviceType: ctrl.deviceType || "TAK.01",
    host: ctrl.ipAddress,
    port: ctrl.port || 8000,
    reader: reader || "0",
  };
}

function faceFromRow(
  fb: {
    id: string;
    ipAddress: string;
    port: number;
    username: string;
    password: string;
    deviceId: string | null;
  } | null,
): FaceBoxConfig | undefined {
  if (!fb) return undefined;
  const id = (fb.deviceId || fb.id).trim();
  const matchIds = Array.from(
    new Set([fb.id, fb.deviceId].map((x) => x?.trim()).filter((x): x is string => !!x)),
  );
  return {
    id,
    matchIds,
    baseUrl: faceBoxBaseUrl(fb.ipAddress.trim(), fb.port),
    username: (fb.username || "admin").trim(),
    password: (fb.password || "").trim(),
  };
}

function missingBarrier(gateId: string, reader: string): BarrierConfig {
  return {
    id: `missing-${gateId}`,
    deviceType: "TAK.01",
    host: "127.0.0.1",
    port: 8000,
    reader,
  };
}

export async function buildDevicesConfigFromDb(): Promise<DevicesConfig> {
  const simulateDevices = await getSimulateDevices();
  const [gates, lanes, controllers, faceBoxesAll] = await Promise.all([
    prisma.deviceGate.findMany({ where: { status: 1 } }),
    prisma.deviceLane.findMany({ where: { status: 1 }, orderBy: { sortOrder: "asc" } }),
    prisma.deviceController.findMany({ where: { status: 1 } }),
    prisma.deviceFaceBox.findMany(),
  ]);

  const ctrlMap = new Map(controllers.map((c) => [c.id, c]));
  const fbMap = new Map<string, (typeof faceBoxesAll)[0]>();
  for (const f of faceBoxesAll) {
    fbMap.set(f.id, f);
    if (f.deviceId) fbMap.set(f.deviceId, f);
  }

  const gateName = new Map(gates.map((g) => [g.id, g.name]));
  const byGate = new Map<string, typeof lanes>();
  for (const lane of lanes) {
    const gid = lane.gateId || `orphan-${lane.id}`;
    if (!byGate.has(gid)) byGate.set(gid, []);
    byGate.get(gid)!.push(lane);
  }

  const builtGates: GateConfig[] = [];
  const cardReaders: CardReaderConfig[] = [];

  for (const [gateId, gateLanes] of byGate) {
    const entry = gateLanes.find((l) => l.laneType === 1) || gateLanes[0];
    const exit = gateLanes.find((l) => l.laneType === 2) || gateLanes.find((l) => l.id !== entry?.id);
    if (!entry) continue;

    const entryCtrlId = firstId(entry.controllerDeviceId);
    const exitCtrlId = firstId(exit?.controllerDeviceId) || entryCtrlId;
    const entryCtrl = entryCtrlId ? ctrlMap.get(entryCtrlId) ?? null : null;
    const exitCtrl = exitCtrlId ? ctrlMap.get(exitCtrlId) ?? null : null;
    const entryBarrier =
      barrierFromController(entryCtrl, entry.reader || "0") || missingBarrier(gateId, entry.reader || "0");
    const exitBarrier =
      barrierFromController(exitCtrl, exit?.reader || entry.reader || "0") || entryBarrier;

    const fbInId = firstId(entry.faceBoxId);
    const fbOutId = firstId(exit?.faceBoxId);
    const faceBoxIn = fbInId ? faceFromRow(fbMap.get(fbInId) ?? null) : undefined;
    const faceBoxOut = (fbOutId ? faceFromRow(fbMap.get(fbOutId) ?? null) : undefined) || faceBoxIn;

    builtGates.push({
      id: gateId,
      name: gateName.get(gateId) || gateId,
      vehicleKind: "Pedestrian",
      entryLaneId: entry.id,
      exitLaneId: exit?.id || entry.id,
      faceBoxIn,
      faceBoxOut,
      entryBarrier,
      exitBarrier,
    });

    for (const lane of gateLanes) {
      const cid = firstId(lane.controllerDeviceId);
      if (!cid) continue;
      const direction = lane.laneType === 2 ? "Exit" : "Entry";
      const parts = String(lane.reader || "0")
        .split(",")
        .map((x) => Number.parseInt(x.trim(), 10))
        .filter((n) => Number.isFinite(n));
      const door = parts.length >= 2 ? parts[0]! : Number.isFinite(lane.door) ? lane.door : 0;
      const reader = parts.length >= 2 ? parts[1]! : parts[0] ?? 0;
      cardReaders.push({
        laneId: lane.id,
        direction,
        controllerId: cid,
        door: door || 0,
        reader: reader || 0,
      });
    }
  }

  const takControllers: TakControllerConfig[] = controllers
    .filter((c) => (c.deviceType || "").toUpperCase().startsWith("TAK"))
    .map((c) => ({
      id: c.id,
      host: c.ipAddress,
      port: c.port,
      oemCode: c.oemCode || 23456,
      serialNo: c.serialNo || undefined,
    }));

  return { simulateDevices, gates: builtGates, cardReaders, takControllers };
}
