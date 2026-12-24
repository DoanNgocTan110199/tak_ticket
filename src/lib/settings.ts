import { prisma } from "@/lib/db";

export async function getSetting(key: string, fallback = "") {
  const row = await prisma.stationSetting.findUnique({ where: { key } });
  return row?.value ?? fallback;
}

export async function setSetting(key: string, value: string) {
  await prisma.stationSetting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

export async function getSimulateDevices(): Promise<boolean> {
  if (process.env.SIMULATE_DEVICES === "true") return true;
  const v = await getSetting("simulateDevices");
  return v === "true" || v === "1";
}
