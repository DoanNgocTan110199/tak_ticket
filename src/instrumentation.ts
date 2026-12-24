export async function register() {
  // Chỉ chạy ở Node runtime: guard dạng này để webpack không bundle
  // các module Node (crypto/net/prisma) vào bản edge khi build.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { refreshDevicesConfig } = await import("@/lib/config");
    await refreshDevicesConfig();
    const { startTagReaderService } = await import("@/devices/tag-reader/service");
    startTagReaderService();
    const { startIntegrationWorker } = await import("@/domain/integration-worker");
    startIntegrationWorker();
  }
}
