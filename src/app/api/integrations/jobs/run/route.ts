import { NextRequest } from "next/server";
import { requireRoles } from "@/lib/api-auth";
import { processDueJobs } from "@/domain/integration-jobs";
import { expireDuePayments } from "@/domain/payments";
import { ok } from "@/lib/json";

/** Chạy ngay hàng đợi đồng bộ (không chờ worker nền). */
export async function POST(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin"]);
  if (error) return error;
  const expired = await expireDuePayments();
  const res = await processDueJobs(50);
  return ok({ ok: true, expired, ...res });
}
