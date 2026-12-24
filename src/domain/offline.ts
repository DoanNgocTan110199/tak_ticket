import { prisma } from "@/lib/db";
import { validateAndConsumeTicket } from "@/domain/ticket-validate";

export async function snapshotTicketsForOffline() {
  const tickets = await prisma.ticket.findMany({
    where: { status: { in: ["issued", "partial"] }, validTo: { gte: new Date() } },
    select: {
      ticketCode: true,
      status: true,
      usedCount: true,
      maxUses: true,
      validFrom: true,
      validTo: true,
      product: { select: { allowedGateIds: true } },
    },
  });
  return tickets;
}

export async function enqueueOffline(kind: string, payload: unknown) {
  return prisma.offlineQueue.create({
    data: { kind, payloadJson: JSON.stringify(payload), status: "pending" },
  });
}

export async function syncOfflineQueue() {
  const pending = await prisma.offlineQueue.findMany({
    where: { status: "pending" },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  const results: { id: string; ok: boolean; error?: string }[] = [];
  for (const item of pending) {
    try {
      const payload = JSON.parse(item.payloadJson) as {
        ticketCode: string;
        laneId: string;
        gateId?: string;
        deviceId?: string;
      };
      if (item.kind === "validate") {
        const r = await validateAndConsumeTicket(payload);
        if (!r.ok && r.reason === "already_used") {
          await prisma.offlineQueue.update({
            where: { id: item.id },
            data: { status: "conflict", error: "already_used", syncedAt: new Date() },
          });
          results.push({ id: item.id, ok: false, error: "conflict" });
          continue;
        }
      }
      await prisma.offlineQueue.update({
        where: { id: item.id },
        data: { status: "synced", syncedAt: new Date() },
      });
      results.push({ id: item.id, ok: true });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await prisma.offlineQueue.update({ where: { id: item.id }, data: { status: "error", error: msg } });
      results.push({ id: item.id, ok: false, error: msg });
    }
  }
  return results;
}
