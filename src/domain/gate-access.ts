import { prisma } from "@/lib/db";
import {
  barrierForLane,
  findGateByFaceBoxId,
  findGateByLaneId,
  findReaderBinding,
  loadDevicesConfig,
  refreshDevicesConfig,
} from "@/lib/config";
import { openBarrier } from "@/devices/barrier/opener";
import { scheduleBarrierAutoClose } from "@/devices/barrier/auto-close";
import { pickCardCodes } from "@/lib/facebox-body";
import { publishLaneEvent } from "@/lib/events-bus";
import { validateAndConsumeTicket } from "@/domain/ticket-validate";
import type { TagReadEvent } from "@/devices/tag-reader/types";

async function ensureDevices() {
  if (loadDevicesConfig().gates.length === 0) await refreshDevicesConfig();
}

async function logAccess(input: {
  laneId: string;
  gateId?: string | null;
  direction?: string | null;
  ticketCode?: string | null;
  credential?: string | null;
  result: string;
  reason?: string | null;
  barrierOpened: boolean;
  deviceId?: string | null;
  meta?: unknown;
}) {
  await prisma.accessEvent.create({
    data: {
      laneId: input.laneId,
      gateId: input.gateId ?? null,
      direction: input.direction ?? null,
      ticketCode: input.ticketCode ?? null,
      credential: input.credential ?? null,
      result: input.result,
      reason: input.reason ?? null,
      barrierOpened: input.barrierOpened,
      deviceId: input.deviceId ?? null,
      metaJson: input.meta ? JSON.stringify(input.meta) : null,
    },
  });
  publishLaneEvent({
    type: input.result === "Allow" ? "Entered" : "Deny",
    at: new Date().toISOString(),
    laneId: input.laneId,
    credential: input.credential,
    result: input.result,
    reason: input.reason ?? undefined,
    direction: input.direction ?? undefined,
  });
}

async function tryOpen(laneId: string) {
  const device = barrierForLane(laneId);
  if (!device) return { ok: false as const, error: "Làn chưa gắn controller" };
  const result = await openBarrier(device);
  if (result.ok) {
    await scheduleBarrierAutoClose(device, { laneId, vehicleKind: "Pedestrian" });
  }
  return result;
}

export async function processCredential(input: {
  ticketCode: string;
  laneId: string;
  deviceId?: string | null;
  open: boolean;
}) {
  await ensureDevices();
  const gate = findGateByLaneId(input.laneId);
  const direction = gate?.entryLaneId === input.laneId ? "Entry" : "Exit";
  const validated = await validateAndConsumeTicket({
    ticketCode: input.ticketCode,
    laneId: input.laneId,
    gateId: gate?.id,
    deviceId: input.deviceId,
  });

  if (!validated.ok || validated.result !== "Allow") {
    await logAccess({
      laneId: input.laneId,
      gateId: gate?.id,
      direction,
      ticketCode: input.ticketCode,
      credential: input.ticketCode,
      result: "Deny",
      reason: validated.reason,
      barrierOpened: false,
      deviceId: input.deviceId,
    });
    return { ...validated, barrierOpened: false as const };
  }

  if (validated.deduped) {
    return { ...validated, barrierOpened: false as const };
  }

  let barrierOpened = false;
  let openError: string | undefined;
  if (input.open) {
    const opened = await tryOpen(input.laneId);
    barrierOpened = opened.ok;
    if (!opened.ok) openError = opened.error;
  }

  await logAccess({
    laneId: input.laneId,
    gateId: gate?.id,
    direction,
    ticketCode: input.ticketCode,
    credential: input.ticketCode,
    result: "Allow",
    reason: openError ? "open_failed" : undefined,
    barrierOpened,
    deviceId: input.deviceId,
    meta: openError ? { openError } : undefined,
  });

  return { ...validated, barrierOpened, openError };
}

function extractTicketCode(payload: Record<string, unknown>): string | null {
  const explicit = ["ticketCode", "TicketCode", "QRCode", "qrCode", "qr"];
  for (const k of explicit) {
    const v = payload[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  const keys = ["Notes", "notes", "utext", "CustomizeID", "PersonUUID", "Name", "name"];
  for (const k of keys) {
    const v = payload[k];
    if (typeof v !== "string" || !v.trim()) continue;
    const t = v.trim();
    if (t.toUpperCase().startsWith("TK") || t.toUpperCase().startsWith("CARD:")) return t;
  }
  const cards = pickCardCodes(payload);
  return cards[0] ?? null;
}

export async function handleFaceAccess(payload: Record<string, unknown>) {
  await ensureDevices();
  const deviceId = String(payload.deviceId || payload.DeviceID || payload.deviceID || "").trim();
  if (!deviceId) return { ok: false as const, error: "Thiếu DeviceID FaceBox" };
  const mapped = findGateByFaceBoxId(deviceId);
  if (!mapped) return { ok: false as const, error: `FaceBox ${deviceId} không map làn` };
  const laneId = mapped.role === "in" ? mapped.gate.entryLaneId : mapped.gate.exitLaneId;

  let code = extractTicketCode(payload);
  if (code?.toLowerCase().startsWith("card:")) {
    const card = code.slice(5);
    const customer = await prisma.customer.findFirst({
      where: { cardCode: card, memberActive: true },
    });
    if (!customer) {
      return processCredential({ ticketCode: card, laneId, deviceId, open: true });
    }
    const pass = await prisma.ticket.findFirst({
      where: { customerId: customer.id, status: { in: ["issued", "partial"] } },
      orderBy: { issuedAt: "desc" },
    });
    if (!pass) return { ok: false as const, error: "Hội viên không có vé còn hiệu lực", result: "Deny" as const };
    code = pass.ticketCode;
  }

  if (!code) {
    await logAccess({
      laneId,
      gateId: mapped.gate.id,
      direction: mapped.role === "in" ? "Entry" : "Exit",
      result: "Deny",
      reason: "unknown_credential",
      barrierOpened: false,
      deviceId,
    });
    return { ok: false as const, error: "Không đọc được mã vé", result: "Deny" as const };
  }

  return processCredential({ ticketCode: code, laneId, deviceId, open: true });
}

export async function handleTagCredential(event: TagReadEvent) {
  await ensureDevices();
  const binding = event.laneId
    ? { laneId: event.laneId }
    : findReaderBinding({
        controllerId: event.controllerId,
        door: event.door,
        reader: event.reader,
      });
  if (!binding) return { ok: false as const, error: "Không map được làn từ reader TAK" };
  return processCredential({
    ticketCode: event.tagCode,
    laneId: binding.laneId,
    deviceId: event.controllerId,
    open: true,
  });
}

export async function handleManualBarrier(input: { laneId: string; action: "open" | "close" }) {
  await ensureDevices();
  const device = barrierForLane(input.laneId);
  if (!device) return { ok: false as const, error: "Làn chưa gắn controller" };
  const { closeBarrier } = await import("@/devices/barrier/opener");
  const result = input.action === "close" ? await closeBarrier(device) : await openBarrier(device);
  await logAccess({
    laneId: input.laneId,
    result: result.ok ? "Allow" : "Deny",
    reason: result.ok ? `manual_${input.action}` : "manual_fail",
    barrierOpened: result.ok && input.action === "open",
    credential: "manual",
  });
  return result;
}
