import { NextRequest } from "next/server";
import { requireRoles } from "@/lib/api-auth";
import { snapshotTicketsForOffline } from "@/domain/offline";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "tech", "operator"]);
  if (error) return error;
  const tickets = await snapshotTicketsForOffline();
  return ok({ ok: true, tickets, count: tickets.length });
}
