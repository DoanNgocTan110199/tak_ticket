import { prisma } from "@/lib/db";

const DEDUP_MS = Number(process.env.GATE_VALIDATE_DEDUP_MS || 2500) || 2500;
const recent = new Map<string, number>();

function parseGateIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (Array.isArray(v)) return v.map(String);
  } catch {
    /* ignore */
  }
  return raw
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

export type ValidateResult = {
  ok: boolean;
  result: "Allow" | "Deny";
  reason?: string;
  ticketId?: string;
  ticketCode?: string;
  status?: string;
  usedCount?: number;
  maxUses?: number;
  deduped?: boolean;
};

export async function validateAndConsumeTicket(input: {
  ticketCode: string;
  laneId: string;
  gateId?: string | null;
  deviceId?: string | null;
}): Promise<ValidateResult> {
  const code = input.ticketCode.trim().toUpperCase();
  if (!code) return { ok: false, result: "Deny", reason: "not_found" };

  const dedupKey = `${input.laneId}|${code}`;
  const now = Date.now();
  const prev = recent.get(dedupKey) || 0;
  if (now - prev < DEDUP_MS) {
    return { ok: true, result: "Allow", reason: "deduped", ticketCode: code, deduped: true };
  }

  const ticket = await prisma.ticket.findUnique({
    where: { ticketCode: code },
    include: { product: true },
  });
  if (!ticket) return { ok: false, result: "Deny", reason: "not_found", ticketCode: code };

  if (ticket.status === "cancelled") {
    return { ok: false, result: "Deny", reason: "cancelled", ticketId: ticket.id, ticketCode: code };
  }
  if (ticket.status === "exchanged") {
    return { ok: false, result: "Deny", reason: "exchanged", ticketId: ticket.id, ticketCode: code };
  }
  if (ticket.status === "expired" || ticket.validTo < new Date() || ticket.validFrom > new Date()) {
    if (ticket.status !== "expired" && ticket.validTo < new Date()) {
      await prisma.ticket.update({ where: { id: ticket.id }, data: { status: "expired" } });
    }
    return { ok: false, result: "Deny", reason: "expired", ticketId: ticket.id, ticketCode: code };
  }
  if (ticket.status === "used" || ticket.usedCount >= ticket.maxUses) {
    return { ok: false, result: "Deny", reason: "already_used", ticketId: ticket.id, ticketCode: code };
  }

  const allowed = parseGateIds(ticket.product.allowedGateIds);
  if (input.gateId && allowed.length && !allowed.includes(input.gateId)) {
    return { ok: false, result: "Deny", reason: "wrong_gate", ticketId: ticket.id, ticketCode: code };
  }

  const consumed = await prisma.$transaction(async (tx) => {
    const updated = await tx.ticket.updateMany({
      where: {
        id: ticket.id,
        usedCount: { lt: ticket.maxUses },
        status: { in: ["issued", "partial"] },
      },
      data: {
        usedCount: { increment: 1 },
      },
    });
    if (updated.count === 0) return null;
    const fresh = await tx.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    const nextStatus =
      fresh.usedCount >= fresh.maxUses ? "used" : fresh.allowReentry || fresh.maxUses > 1 ? "partial" : "used";
    if (fresh.status !== nextStatus) {
      await tx.ticket.update({ where: { id: ticket.id }, data: { status: nextStatus } });
    }
    await tx.ticketUsage.create({
      data: {
        ticketId: ticket.id,
        laneId: input.laneId,
        gateId: input.gateId ?? null,
        result: "Allow",
        deviceId: input.deviceId ?? null,
      },
    });
    return { ...fresh, status: nextStatus };
  });

  if (!consumed) {
    return { ok: false, result: "Deny", reason: "already_used", ticketId: ticket.id, ticketCode: code };
  }

  recent.set(dedupKey, now);
  if (recent.size > 500) {
    for (const [k, t] of recent) if (now - t > 15_000) recent.delete(k);
  }

  return {
    ok: true,
    result: "Allow",
    ticketId: ticket.id,
    ticketCode: code,
    status: consumed.status,
    usedCount: consumed.usedCount,
    maxUses: consumed.maxUses,
  };
}

export function resetDedupForTests() {
  recent.clear();
}
