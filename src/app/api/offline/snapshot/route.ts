import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { snapshotTicketsForOffline } from "@/domain/offline";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin", "tech", "operator"], "offline.sync");
  if (error) return error;
  const tickets = await snapshotTicketsForOffline();
  return ok({ ok: true, tickets, count: tickets.length });
}
