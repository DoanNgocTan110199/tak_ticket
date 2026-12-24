import { NextRequest } from "next/server";
import { requireAccess, assertSiteAllowed } from "@/lib/rbac/policy";
import { decideApproval } from "@/domain/approvals";
import { prisma } from "@/lib/db";
import { clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** Duyệt/từ chối đề xuất 2 bước; người đề xuất không tự duyệt (403 ở domain). */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { actor, error, access } = await requireAccess(req, ["admin"], "approval.approve");
  if (error) return error;
  const { id } = await ctx.params;
  const body = await readJson(req);
  const decision = String(body.decision || "");
  if (decision !== "approve" && decision !== "reject") return fail("decision phải là approve hoặc reject");
  const reason = String(body.reason || "").trim();
  if (reason.length < 3) return fail("Lý do duyệt/từ chối bắt buộc (tối thiểu 3 ký tự)");
  const approval = await prisma.approvalRequest.findUnique({ where: { id }, select: { siteId: true } });
  if (!approval) return fail("Không tìm thấy đề xuất", 404);
  const siteError = await assertSiteAllowed(req, actor!, access, approval.siteId, "ApprovalRequest");
  if (siteError) return siteError;
  const res = await decideApproval({ id, decider: actor!, decision, decisionReason: reason, ip: clientIp(req) });
  if (!res.ok) return fail(res.error, res.status);
  return ok({ ok: true, approval: res.approval });
}
