import type { SessionUser } from "@/lib/session";

/** Khách / đại lý chỉ thao tác trên đơn của chính mình; nhân viên xem mọi đơn. */
export function canAccessOrder(actor: SessionUser, order: { customerId: string | null; agentId: string | null }) {
  if (actor.role === "customer") return !!actor.customerId && order.customerId === actor.customerId;
  if (actor.role === "agent") return !!actor.agentId && order.agentId === actor.agentId;
  return true;
}
