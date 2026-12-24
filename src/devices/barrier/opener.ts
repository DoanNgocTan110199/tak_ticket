import net from "net";
import type { BarrierConfig } from "@/lib/config";
import { loadDevicesConfig } from "@/lib/config";
import { getTakConnectionById } from "@/devices/tak/connection";

export type BarrierResult = { ok: true } | { ok: false; error: string };

/** Open/close barrier. VHB = one-shot TCP text; TAK.01 = persistent connection OpenDoor. */
export async function openBarrier(device: BarrierConfig): Promise<BarrierResult> {
  return executeBarrier(device, false);
}

export async function closeBarrier(device: BarrierConfig): Promise<BarrierResult> {
  return executeBarrier(device, true);
}

async function executeBarrier(device: BarrierConfig, close: boolean): Promise<BarrierResult> {
  const simulate = loadDevicesConfig().simulateDevices;
  if (simulate) {
    console.info(
      `[barrier:simulate] ${close ? "close" : "open"} ${device.id} ${device.host}:${device.port} reader=${device.reader}`,
    );
    return { ok: true };
  }

  const type = (device.deviceType || "").toUpperCase();
  if (type === "VHB.01" || type.startsWith("VHB")) {
    return executeVhb(device, close);
  }
  if (type === "TAK.01" || type.startsWith("TAK")) {
    return executeTak(device, close);
  }
  return { ok: false, error: `Loại barrier chưa hỗ trợ: ${device.deviceType}` };
}

async function executeTak(device: BarrierConfig, close: boolean): Promise<BarrierResult> {
  const reader = Number.parseInt((device.reader || "0").split(",")[0].trim(), 10) || 0;
  // Prefer connection keyed by barrier id or matching takControllers host
  let conn = getTakConnectionById(device.id);
  if (!conn) {
    const cfg = loadDevicesConfig();
    const match = (cfg.takControllers || []).find(
      (c) => c.host === device.host && c.port === device.port,
    );
    if (match) conn = getTakConnectionById(match.id);
  }
  if (!conn) {
    // Lazy create ephemeral connection for open/close
    const { getTakConnection } = await import("@/devices/tak/connection");
    conn = getTakConnection({
      id: device.id,
      host: device.host,
      port: device.port,
      oemCode: 23456,
    });
    conn.start();
    await new Promise((r) => setTimeout(r, 400));
  }

  const result = close ? await conn.closeDoor(reader) : await conn.openDoor(reader);
  if (result.ok) {
    console.info(`[barrier] TAK ${close ? "closed" : "opened"} ${device.id} reader=${reader}`);
  }
  return result;
}

function executeVhb(device: BarrierConfig, close: boolean): Promise<BarrierResult> {
  return new Promise((resolve) => {
    const client = new net.Socket();
    const command = close
      ? `*[Output][${device.reader}]Close[Time]500[!]`
      : `*[Output][${device.reader}]Open[Time]5000[!]`;

    const timer = setTimeout(() => {
      client.destroy();
      resolve({ ok: false, error: `Timeout VHB ${device.host}:${device.port}` });
    }, 3000);

    client.once("error", (err) => {
      clearTimeout(timer);
      resolve({ ok: false, error: `VHB lỗi: ${err.message}` });
    });

    client.connect(device.port, device.host, () => {
      client.write(command, "utf8", () => {
        clearTimeout(timer);
        client.end();
        resolve({ ok: true });
      });
    });
  });
}
