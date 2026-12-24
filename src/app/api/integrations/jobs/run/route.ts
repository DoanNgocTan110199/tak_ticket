import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { processDueJobs } from "@/domain/integration-jobs";
import { expireDuePayments } from "@/domain/payments";
import { ok } from "@/lib/json";
import { writeAudit, clientIp } from "@/lib/audit";

/** Chạy ngay hàng đợi đồng bộ (không chờ worker nền). */
export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "integration.manage");
  if (error) return error;
  const expired = await expireDuePayments();
  const res = await processDueJobs(50);
  await writeAudit({ actor, action: "integration_jobs_run", entity: "IntegrationJob", ip: clientIp(req), detail: { expired, ...res } }).catch(() => undefined);
  return ok({ ok: true, expired, ...res });
}
