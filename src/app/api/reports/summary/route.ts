import { NextRequest } from "next/server";
import { requireRoles } from "@/lib/api-auth";
import { summaryReport } from "@/domain/reports";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin", "cashier", "agent"]);
  if (error) return error;
  const data = await summaryReport();
  return ok({ ok: true, ...data });
}
