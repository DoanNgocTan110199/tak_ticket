import { getSetting } from "@/lib/settings";

export async function getBarrierAutoCloseSettings() {
  const enabled = (await getSetting("autoCloseBarrier", "1")) !== "0";
  const idleMs = Number(await getSetting("autoCloseIdleMs", "5000")) || 5000;
  const maxMs = Number(await getSetting("autoCloseMaxMs", "20000")) || 20000;
  return { enabled, idleMs, maxMs };
}
