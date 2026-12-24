import { loadDevicesConfig, type TakControllerConfig } from "@/lib/config";
import { getTakConnection, stopAllTakConnections } from "@/devices/tak/connection";
import type { TagReadEvent } from "@/devices/tag-reader/types";
import { handleTagCredential } from "@/domain/gate-access";

type GlobalReader = {
  tagReaderStarted?: boolean;
  tagReaderFingerprint?: string;
};

function fingerprint(controllers: TakControllerConfig[]): string {
  return controllers.map((c) => `${c.id}@${c.host}:${c.port}:${c.oemCode ?? ""}`).join("|");
}

export function startTagReaderService(forceRestart = false) {
  const g = globalThis as unknown as GlobalReader;
  const cfg = loadDevicesConfig();

  if (cfg.simulateDevices) {
    if (g.tagReaderStarted) {
      stopAllTakConnections();
      g.tagReaderStarted = false;
      g.tagReaderFingerprint = undefined;
    }
    console.info("[tag-reader] simulateDevices=true — skip TCP TAK");
    return;
  }

  const controllers = cfg.takControllers || [];
  if (controllers.length === 0) {
    console.info("[tag-reader] chưa có DeviceController TAK");
    return;
  }

  const fp = fingerprint(controllers);
  const attach = () => {
    for (const c of controllers) {
      const conn = getTakConnection(c);
      conn.setCardHandler((event: TagReadEvent) => {
        void handleTagCredential(event).catch((err) => {
          console.error("[tag-reader] handleTagCredential failed", err);
        });
      });
    }
  };

  if (g.tagReaderStarted && g.tagReaderFingerprint === fp && !forceRestart) {
    attach();
    return;
  }

  if (g.tagReaderStarted) stopAllTakConnections();
  g.tagReaderStarted = true;
  g.tagReaderFingerprint = fp;
  attach();
  for (const c of controllers) {
    getTakConnection(c).start();
    console.info(`[tag-reader] starting TAK ${c.id} ${c.host}:${c.port}`);
  }
}

export async function afterDeviceMutation() {
  const { invalidateDevicesConfig, refreshDevicesConfig } = await import("@/lib/config");
  invalidateDevicesConfig();
  await refreshDevicesConfig();
  startTagReaderService(true);
}
