import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { cancelJob, retryJob } from "@/domain/integration-jobs";
import { prisma } from "@/lib/db";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** Chi tiết job (payload / phản hồi MISA đã che khoá). */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { error } = await requireAccess(req, ["admin"], "integration.manage");
  if (error) return error;
  const { id } = await ctx.params;
  const job = await prisma.integrationJob.findUnique({ where: { id } });
  if (!job) return fail("Không tìm thấy job", 404);
  return ok({ ok: true, job });
}

/** action=retry | cancel */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { actor, error } = await requireAccess(req, ["admin"], "integration.manage");
  if (error) return error;
  const { id } = await ctx.params;
  const action = String((await readJson(req)).action || "");
  const res = action === "retry" ? await retryJob(id) : action === "cancel" ? await cancelJob(id) : null;
  if (!res) return fail("action không hợp lệ");
  if (!res.ok) return fail(res.error);
  await writeAudit({ actor, action: `job_${action}`, entity: "IntegrationJob", entityId: id, ip: clientIp(req) });
  return ok({ ok: true, ...("job" in res ? { job: res.job } : {}) });
}
