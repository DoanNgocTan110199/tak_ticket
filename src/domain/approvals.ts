import { prisma } from "@/lib/db";
import { getNumberSetting } from "@/lib/app-settings";
import { rbacMode } from "@/lib/rbac/policy";
import { writeAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/session";
import { refundTicket, exchangeTicket } from "@/domain/exceptions";
import { confirmPayment, matchBankTransactionToOrder } from "@/domain/payments";

/**
 * RBAC-4 maker-checker: việc tiền bạc trên ngưỡng phải đề xuất -> người khác duyệt.
 * - legacy/shadow: giữ hành vi cũ (thực thi ngay); shadow ghi audit lệch.
 * - enforce: trên ngưỡng tạo ApprovalRequest, chưa duyệt không đổi vé/tiền;
 *   dưới ngưỡng người đề xuất xử lý trực tiếp (plan RBAC-0).
 * Ngưỡng mặc định 500.000đ (APPROVAL_THRESHOLD_VND, sửa ở Tham số hệ thống/.env)
 * là đề xuất vận hành, Đoàn chỉnh theo thực tế — không phải chốt cuối.
 */
export type ApprovalKind =
  | "ticket_refund"
  | "ticket_exchange"
  | "payment_confirm_manual"
  | "bank_match"
  | "agent_credit";

export const APPROVAL_KIND_LABEL: Record<ApprovalKind, string> = {
  ticket_refund: "Hoàn vé",
  ticket_exchange: "Đổi vé",
  payment_confirm_manual: "Xác nhận thanh toán thủ công",
  bank_match: "Khớp tay giao dịch ngân hàng",
  agent_credit: "Điều chỉnh đại lý/hạn mức",
};

export async function approvalThreshold(): Promise<number> {
  const n = await getNumberSetting("APPROVAL_THRESHOLD_VND");
  return Number.isFinite(n) && n >= 0 ? n : 500_000;
}

export async function approvalExpiryHours(): Promise<number> {
  const n = await getNumberSetting("APPROVAL_EXPIRY_HOURS");
  return Number.isFinite(n) && n > 0 ? n : 72;
}

export type ApprovalDraft = {
  kind: ApprovalKind;
  amount: number;
  siteId: string | null;
  entityKey: string;
  summary: string;
  payload: Record<string, unknown>;
  reason: string;
};

/**
 * Cổng maker-checker cho route tiền bạc.
 * Trả "execute" = làm ngay; "approval" = đã tạo đề xuất chờ duyệt.
 */
export async function makerCheckerGate(
  actor: SessionUser,
  draft: ApprovalDraft,
  ip?: string | null,
): Promise<
  | { action: "execute" }
  | { action: "approval"; approval: Awaited<ReturnType<typeof createApproval>> }
> {
  const threshold = await approvalThreshold();
  const needsApproval = draft.amount > threshold;
  const mode = rbacMode();
  if (mode !== "enforce" || !needsApproval) {
    if (mode === "shadow" && needsApproval) {
      await writeAudit({
        actor,
        action: "rbac_shadow_deny",
        entity: "ApprovalRequest",
        entityId: draft.entityKey,
        ip,
        detail: {
          kind: draft.kind,
          amount: draft.amount,
          threshold,
          note: "RBAC-4 shadow: enforce sẽ yêu cầu duyệt 2 bước, shadow vẫn thực thi ngay",
        },
      }).catch(() => undefined);
    }
    return { action: "execute" };
  }
  const approval = await createApproval(actor, draft);
  await writeAudit({
    actor,
    action: "approval_request",
    entity: "ApprovalRequest",
    entityId: approval.id,
    ip,
    detail: { kind: draft.kind, amount: draft.amount, threshold, reason: draft.reason, summary: draft.summary },
  }).catch(() => undefined);
  return { action: "approval", approval };
}

/** Tạo đề xuất; trùng đối tượng đang chờ thì trả đề xuất cũ, không nhân đôi. */
export async function createApproval(actor: SessionUser, draft: ApprovalDraft) {
  await expireDueApprovals();
  const existing = await prisma.approvalRequest.findFirst({
    where: { entityKey: draft.entityKey, status: "pending" },
    orderBy: { createdAt: "desc" },
  });
  if (existing) return existing;
  const hours = await approvalExpiryHours();
  return prisma.approvalRequest.create({
    data: {
      kind: draft.kind,
      siteId: draft.siteId,
      amount: Math.round(draft.amount),
      entityKey: draft.entityKey,
      summary: draft.summary,
      payloadJson: JSON.stringify(draft.payload),
      reason: draft.reason,
      requestedById: actor.id,
      expiresAt: new Date(Date.now() + hours * 3600_000),
    },
  });
}

export async function expireDueApprovals() {
  await prisma.approvalRequest.updateMany({
    where: { status: "pending", expiresAt: { lt: new Date() } },
    data: { status: "expired" },
  });
}

async function executePayload(kind: string, payload: Record<string, unknown>, deciderId: string) {
  switch (kind as ApprovalKind) {
    case "ticket_refund":
      return refundTicket({
        ticketCode: String(payload.ticketCode),
        reason: String(payload.reason || "Hoàn vé theo đề xuất đã duyệt"),
        actorId: deciderId,
      });
    case "ticket_exchange":
      return exchangeTicket({ oldCode: String(payload.ticketCode), newProductId: String(payload.newProductId) });
    case "payment_confirm_manual":
      return confirmPayment({
        paymentId: String(payload.paymentId),
        by: "manual",
        note: String(payload.note || "Xác nhận thủ công theo đề xuất đã duyệt"),
        allowExpired: true,
      });
    case "bank_match":
      return matchBankTransactionToOrder(String(payload.bankTransactionId), String(payload.orderCode));
    case "agent_credit": {
      const item = await prisma.agent.upsert({
        where: { code: String(payload.code) },
        create: {
          code: String(payload.code),
          name: String(payload.name || payload.code),
          contact: payload.contact ? String(payload.contact) : null,
          status: String(payload.status || "pending"),
          creditLimit: Number(payload.creditLimit ?? 0),
          discountPercent: Number(payload.discountPercent ?? 0),
        },
        update: {
          name: String(payload.name || payload.code),
          contact: payload.contact === undefined ? undefined : payload.contact ? String(payload.contact) : null,
          status: String(payload.status || "pending"),
          creditLimit: Number(payload.creditLimit ?? 0),
          discountPercent: Number(payload.discountPercent ?? 0),
        },
      });
      return { ok: true as const, item };
    }
    default:
      return { ok: false as const, error: `Loại đề xuất không hỗ trợ: ${kind}` };
  }
}

/**
 * Duyệt/từ chối một đề xuất. Người đề xuất không tự duyệt việc của mình.
 * Duyệt: giành quyền thực thi nguyên tử (pending -> processing) nên hai người
 * duyệt cùng lúc chỉ một lần thực thi; thực thi lỗi ghi failed, không âm thầm
 * quay lại pending. Từ chối: không thực thi, dữ liệu nghiệp vụ nguyên trạng.
 */
export async function decideApproval(input: {
  id: string;
  decider: SessionUser;
  decision: "approve" | "reject";
  decisionReason: string;
  ip?: string | null;
}) {
  await expireDueApprovals();
  const approval = await prisma.approvalRequest.findUnique({ where: { id: input.id } });
  if (!approval) return { ok: false as const, error: "Không tìm thấy đề xuất", status: 404 };
  if (approval.requestedById === input.decider.id) {
    return { ok: false as const, error: "Người đề xuất không tự duyệt việc của mình", status: 403 };
  }
  if (approval.status === "expired") {
    return { ok: false as const, error: "Đề xuất đã hết hạn duyệt, cần đề xuất lại", status: 409 };
  }
  if (approval.status !== "pending") {
    return { ok: false as const, error: `Đề xuất đã được xử lý (${approval.status})`, status: 409 };
  }

  if (input.decision === "reject") {
    const upd = await prisma.approvalRequest.updateMany({
      where: { id: approval.id, status: "pending" },
      data: {
        status: "rejected",
        decidedById: input.decider.id,
        decisionReason: input.decisionReason,
        decidedAt: new Date(),
      },
    });
    if (!upd.count) return { ok: false as const, error: "Đề xuất vừa được xử lý, tải lại danh sách", status: 409 };
    await writeAudit({
      actor: input.decider,
      action: "approval_reject",
      entity: "ApprovalRequest",
      entityId: approval.id,
      ip: input.ip,
      detail: { kind: approval.kind, amount: approval.amount, reason: input.decisionReason },
    }).catch(() => undefined);
    return { ok: true as const, approval: await prisma.approvalRequest.findUniqueOrThrow({ where: { id: approval.id } }) };
  }

  const claim = await prisma.approvalRequest.updateMany({
    where: { id: approval.id, status: "pending" },
    data: { status: "processing", decidedById: input.decider.id, decisionReason: input.decisionReason },
  });
  if (!claim.count) return { ok: false as const, error: "Đề xuất vừa được xử lý, tải lại danh sách", status: 409 };

  const payload = JSON.parse(approval.payloadJson) as Record<string, unknown>;
  const result = await executePayload(approval.kind, payload, input.decider.id).catch((e) => ({
    ok: false as const,
    error: e instanceof Error ? e.message : "Thực thi đề xuất thất bại",
  }));
  const done = await prisma.approvalRequest.update({
    where: { id: approval.id },
    data: {
      status: result.ok ? "approved" : "failed",
      decidedAt: new Date(),
      resultJson: JSON.stringify(result).slice(0, 4000),
    },
  });
  await writeAudit({
    actor: input.decider,
    action: result.ok ? "approval_approve" : "approval_execute_failed",
    entity: "ApprovalRequest",
    entityId: approval.id,
    ip: input.ip,
    detail: {
      kind: approval.kind,
      amount: approval.amount,
      reason: input.decisionReason,
      requestedById: approval.requestedById,
      error: result.ok ? undefined : (result as { error?: string }).error,
    },
  }).catch(() => undefined);
  if (!result.ok) {
    return { ok: false as const, error: (result as { error?: string }).error || "Thực thi thất bại", status: 400, approval: done };
  }
  return { ok: true as const, approval: done, result };
}

/** Số tiền + site của vé để so ngưỡng trước khi hoàn/đổi. */
export async function ticketApprovalPreview(ticketCode: string) {
  const ticket = await prisma.ticket.findUnique({
    where: { ticketCode: ticketCode.toUpperCase() },
    include: { order: true, product: true },
  });
  if (!ticket) return null;
  const count = await prisma.ticket.count({ where: { orderId: ticket.orderId } });
  return {
    ticket,
    refundAmount: Math.round(ticket.order.total / Math.max(1, count)),
    siteId: ticket.order.siteId,
  };
}
