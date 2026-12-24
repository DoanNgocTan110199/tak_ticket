import { NextRequest } from "next/server";
import { requireAccess, rbacMode } from "@/lib/rbac/policy";
import { makerCheckerGate } from "@/domain/approvals";
import { prisma } from "@/lib/db";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "agent"], "agent.view");
  if (error) return error;
  // RBAC-2 IDOR: đại lý thiếu liên kết -> phạm vi rỗng, không xem mọi đại lý.
  const items =
    actor!.role === "agent"
      ? await prisma.agent.findMany({ where: { id: actor!.agentId ?? "__none__" } })
      : await prisma.agent.findMany({ orderBy: { name: "asc" } });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "approval.request");
  if (error) return error;
  const body = await readJson(req);
  const code = String(body.code || "").trim().toUpperCase();
  if (!code) return fail("code bắt buộc");
  // RBAC-4: tạo mới/sửa hạn mức trên ngưỡng phải duyệt 2 bước ở enforce.
  const existing = await prisma.agent.findUnique({ where: { code } });
  const newLimit = Number(body.creditLimit ?? 0);
  const delta = existing ? Math.abs(newLimit - existing.creditLimit) : newLimit;
  const reason = String(body.reason || "").trim();
  if (rbacMode() === "enforce" && delta > 0 && reason.length < 3) {
    return fail("Lý do điều chỉnh hạn mức bắt buộc (tối thiểu 3 ký tự)");
  }
  const gate = await makerCheckerGate(actor!, {
    kind: "agent_credit",
    amount: delta,
    siteId: null,
    entityKey: `agent:${code}`,
    summary: `${existing ? "Sửa" : "Tạo"} đại lý ${code} — hạn mức ${newLimit.toLocaleString("vi-VN")}đ`,
    payload: {
      code, name: body.name, contact: body.contact, status: body.status,
      creditLimit: newLimit, discountPercent: Number(body.discountPercent ?? 0), reason,
    },
    reason: reason || "Điều chỉnh đại lý/hạn mức",
  }, clientIp(req));
  if (gate.action === "approval") {
    return ok({ ok: true, approvalRequired: true, approval: gate.approval, message: "Đã gửi đề xuất đại lý/hạn mức, chờ người khác duyệt" }, 202);
  }
  const item = await prisma.agent.upsert({
    where: { code },
    create: {
      code,
      name: String(body.name || code),
      contact: body.contact ? String(body.contact) : null,
      status: String(body.status || "pending"),
      creditLimit: Number(body.creditLimit ?? 0),
      discountPercent: Number(body.discountPercent ?? 0),
    },
    update: {
      name: String(body.name || code),
      contact: body.contact === undefined ? undefined : body.contact ? String(body.contact) : null,
      status: String(body.status || "pending"),
      creditLimit: Number(body.creditLimit ?? 0),
      discountPercent: Number(body.discountPercent ?? 0),
    },
  });
  await writeAudit({ actor, action: "agent_upsert", entity: "Agent", entityId: item.id, ip: clientIp(req), detail: { code, creditLimit: newLimit } });
  return ok({ ok: true, item });
}

export async function DELETE(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin"], "agent.credit_manage");
  if (error) return error;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id bắt buộc");
  const agent = await prisma.agent.findUnique({ where: { id }, include: { _count: { select: { orders: true } } } });
  if (!agent) return fail("Không tìm thấy đại lý", 404);
  if (agent._count.orders > 0) {
    return fail("Đại lý đã có đơn hàng nên không thể xóa. Hãy chuyển trạng thái sang Tạm khóa.", 409);
  }
  await prisma.user.updateMany({ where: { agentId: id }, data: { agentId: null } });
  await prisma.agent.delete({ where: { id } });
  await writeAudit({ actor, action: "delete", entity: "Agent", entityId: id, ip: clientIp(req) });
  return ok({ ok: true });
}
