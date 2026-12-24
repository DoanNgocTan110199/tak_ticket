import type { CardReaderConfig, DevicesConfig, GateConfig } from "@/lib/config-types";
import { buildDevicesConfigFromDb } from "@/lib/device-catalog";

export type {
  BarrierConfig,
  CardReaderConfig,
  DevicesConfig,
  FaceBoxConfig,
  GateConfig,
  TakControllerConfig,
} from "@/lib/config-types";

let cached: DevicesConfig | null = null;
let loading: Promise<DevicesConfig> | null = null;

const emptyConfig = (): DevicesConfig => ({
  simulateDevices: true,
  gates: [],
  cardReaders: [],
  takControllers: [],
});

export function loadDevicesConfig(): DevicesConfig {
  if (cached) return cached;
  console.warn("[config] Devices cache trống — gọi refreshDevicesConfig() lúc boot.");
  return emptyConfig();
}

export async function refreshDevicesConfig(): Promise<DevicesConfig> {
  if (loading) return loading;
  loading = (async () => {
    try {
      const cfg = await buildDevicesConfigFromDb();
      cached = cfg;
      console.info(
        `[config] loaded: gates=${cfg.gates.length} readers=${cfg.cardReaders.length} tak=${cfg.takControllers?.length || 0} simulate=${cfg.simulateDevices}`,
      );
      return cfg;
    } finally {
      loading = null;
    }
  })();
  return loading;
}

export function invalidateDevicesConfig() {
  cached = null;
}

export function findGateByLaneId(laneId: string): GateConfig | undefined {
  return loadDevicesConfig().gates.find((g) => g.entryLaneId === laneId || g.exitLaneId === laneId);
}

export function findLaneRole(laneId: string): { gate: GateConfig; role: "in" | "out" } | undefined {
  const gate = findGateByLaneId(laneId);
  if (!gate) return undefined;
  return { gate, role: gate.entryLaneId === laneId ? "in" : "out" };
}

export function findGateByFaceBoxId(faceBoxId: string): { gate: GateConfig; role: "in" | "out" } | undefined {
  const want = faceBoxId.trim();
  if (!want) return undefined;
  const cfg = loadDevicesConfig();
  const matches = (fb?: { id: string; matchIds?: string[] }) => {
    if (!fb) return false;
    const ids = fb.matchIds?.length ? fb.matchIds : [fb.id];
    return ids.some((a) => a.localeCompare(want, undefined, { sensitivity: "accent" }) === 0);
  };
  for (const g of cfg.gates) {
    if (matches(g.faceBoxIn)) return { gate: g, role: "in" };
  }
  for (const g of cfg.gates) {
    if (matches(g.faceBoxOut)) return { gate: g, role: "out" };
  }
  return undefined;
}

export function findReaderBinding(input: {
  controllerId: string;
  door: number;
  reader: number;
}): CardReaderConfig | undefined {
  const cfg = loadDevicesConfig();
  const sameCtrl = cfg.cardReaders.filter((r) => r.controllerId === input.controllerId);
  const exact = sameCtrl.find((r) => r.door === input.door && r.reader === input.reader);
  if (exact) return exact;
  const byDoor = sameCtrl.find((r) => r.door === input.door);
  if (byDoor) return byDoor;
  return sameCtrl.find((r) => r.reader === input.reader);
}

export function findReaderByLaneId(laneId: string): CardReaderConfig | undefined {
  return loadDevicesConfig().cardReaders.find((r) => r.laneId === laneId);
}

export function barrierForLane(laneId: string) {
  const mapped = findLaneRole(laneId);
  if (!mapped) return null;
  return mapped.role === "in" ? mapped.gate.entryBarrier : mapped.gate.exitBarrier;
}
