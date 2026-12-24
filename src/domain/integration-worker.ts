import { processDueJobs } from "@/domain/integration-jobs";
import { expireDuePayments } from "@/domain/payments";

const g = globalThis as unknown as { __takIntegrationWorker?: NodeJS.Timeout };

/** Worker nền: hết hạn phiên VietQR và đẩy job MISA đến hạn (mặc định mỗi 15 giây). */
export function startIntegrationWorker() {
  if (g.__takIntegrationWorker) return;
  const everyMs = (Number(process.env.INTEGRATION_WORKER_SEC || 15) || 15) * 1000;
  g.__takIntegrationWorker = setInterval(() => {
    void (async () => {
      try {
        await expireDuePayments();
        await processDueJobs();
      } catch (e) {
        console.error("[integration-worker]", e);
      }
    })();
  }, everyMs);
  console.info(`[integration-worker] started, every ${everyMs / 1000}s`);
}
