export async function register() {
  if (process.env.NEXT_RUNTIME === "edge") return;
  const { refreshDevicesConfig } = await import("@/lib/config");
  await refreshDevicesConfig();
  const { startTagReaderService } = await import("@/devices/tag-reader/service");
  startTagReaderService();
  const { startIntegrationWorker } = await import("@/domain/integration-worker");
  startIntegrationWorker();
}
