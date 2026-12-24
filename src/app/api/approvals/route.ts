import { NextRequest } from "next/server";
import { requireAccess, actorAccess, hasPermission, restrictedSiteIds, rbacMode } from "@/lib/rbac/policy";
import { expireDueApprovals, APPROVAL_KIND_LABEL, type ApprovalKind } from "@/domain/approvals";
import { prisma } from "@/lib/db";
import { ok } from "@/lib/json";

/** Hàng đợi duyệt: người duyệt thấy đề xuất chờ trong phạm vi site; ai cũng thấy đề xuất của mình. */
export async function GET(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "cashier"], "approval.request");
  if (error) return error;
  await expireDueApprovals();
  const access = await actorAccess(actor!);
  const canApprove = rbacMode() === "legacy" ? actor!.role === "admin" : hasPermission(access, "approval.approve");
  const siteIds = rbacMode() === "enforce" ? restrictedSiteIds(actor!, access) : null;
  const pending = canApprove
    ? await prisma.approvalRequest.findMany({
        where: {
          status: "pending",
          ...(siteIds ? { OR: [{ siteId: { in: siteIds } }, { siteId: null }] } : {}),
        },
        include: { requestedBy: { select: { name: true, username: true } }, site: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
        take: 100,
      })
    : [];
  const mine = await prisma.approvalRequest.findMany({
    where: { requestedById: actor!.id },
    include: { decidedBy: { select: { name: true } }, site: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const view = (a: (typeof pending)[number] | (typeof mine)[number]) => ({
    id: a.id,
    kind: a.kind,
    kindLabel: APPROVAL_KIND_LABEL[a.kind as ApprovalKind] ?? a.kind,
    status: a.status,
    amount: a.amount,
    summary: a.summary,
    reason: a.reason,
    siteName: "site" in a ? a.site?.name ?? null : null,
    requestedByName: "requestedBy" in a ? a.requestedBy.name : actor!.name,
    decidedByName: "decidedBy" in a ? a.decidedBy?.name ?? null : null,
    decisionReason: a.decisionReason,
    expiresAt: a.expiresAt,
    createdAt: a.createdAt,
    isMine: a.requestedById === actor!.id,
  });
  return ok({ canApprove, pending: pending.map(view), mine: mine.map(view) });
}
