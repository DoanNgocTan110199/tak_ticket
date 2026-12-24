import type { BarrierConfig } from "@/lib/config-types";
import { getBarrierAutoCloseSettings } from "@/lib/station-settings";
import { closeBarrier } from "@/devices/barrier/opener";
import { publishLaneEvent } from "@/lib/events-bus";

type PendingClose = {
  device: BarrierConfig;
  laneId?: string;
  vehicleKind?: string;
  openedAt: number;
  idleTimer: ReturnType<typeof setTimeout>;
  maxTimer: ReturnType<typeof setTimeout>;
};

const pendingByBarrier = new Map<string, PendingClose>();

export function barrierAutoCloseKey(device: BarrierConfig): string {
  return device.id || `${device.host}:${device.port}:${device.reader || "0"}`;
}

function clearTimers(pending: PendingClose) {
  clearTimeout(pending.idleTimer);
  clearTimeout(pending.maxTimer);
}

export function cancelBarrierAutoClose(device: BarrierConfig) {
  const key = barrierAutoCloseKey(device);
  const pending = pendingByBarrier.get(key);
  if (!pending) return;
  clearTimers(pending);
  pendingByBarrier.delete(key);
}

async function executeClose(key: string, reason: "idle" | "max") {
  const pending = pendingByBarrier.get(key);
  if (!pending) return;
  clearTimers(pending);
  pendingByBarrier.delete(key);

  const result = await closeBarrier(pending.device);
  if (!result.ok) {
    console.warn(
      `[barrier:auto-close] ${reason} close fail ${key}: ${result.error}`,
    );
    return;
  }
  console.info(`[barrier:auto-close] ${reason} closed ${key}`);
  if (pending.laneId) {
    publishLaneEvent({
      type: "BarrierClosed",
      at: new Date().toISOString(),
      laneId: pending.laneId,
      vehicleKind: pending.vehicleKind,
      message: `auto_close_${reason}`,
    });
  }
}

function armIdle(key: string, idleMs: number) {
  const pending = pendingByBarrier.get(key);
  if (!pending) return;
  clearTimeout(pending.idleTimer);
  pending.idleTimer = setTimeout(() => {
    void executeClose(key, "idle");
  }, idleMs);
}

/**
 * Sau khi SW mở barrier: lên lịch đóng.
 * - idleMs: reset mỗi lần còn tín hiệu (UHF bump)
 * - maxMs: trần từ lần mở đầu, không reset
 */
export async function scheduleBarrierAutoClose(
  device: BarrierConfig,
  meta?: { laneId?: string; vehicleKind?: string },
) {
  const settings = await getBarrierAutoCloseSettings();
  if (!settings.enabled) return;

  const key = barrierAutoCloseKey(device);
  const existing = pendingByBarrier.get(key);
  if (existing) {
    existing.device = device;
    if (meta?.laneId) existing.laneId = meta.laneId;
    if (meta?.vehicleKind) existing.vehicleKind = meta.vehicleKind;
    armIdle(key, settings.idleMs);
    return;
  }

  const openedAt = Date.now();
  const pending: PendingClose = {
    device,
    laneId: meta?.laneId,
    vehicleKind: meta?.vehicleKind,
    openedAt,
    idleTimer: setTimeout(() => {
      void executeClose(key, "idle");
    }, settings.idleMs),
    maxTimer: setTimeout(() => {
      void executeClose(key, "max");
    }, settings.maxMs),
  };
  pendingByBarrier.set(key, pending);

  console.info(
    `[barrier:auto-close] armed ${key} idle=${settings.idleMs}ms max=${settings.maxMs}ms`,
  );
}

/** UHF còn đọc / update thời gian ra → reset idle (giữ max từ lần mở). */
export async function bumpBarrierAutoClose(device: BarrierConfig) {
  const settings = await getBarrierAutoCloseSettings();
  if (!settings.enabled) return;

  const key = barrierAutoCloseKey(device);
  const pending = pendingByBarrier.get(key);
  if (!pending) return;

  armIdle(key, settings.idleMs);
}
