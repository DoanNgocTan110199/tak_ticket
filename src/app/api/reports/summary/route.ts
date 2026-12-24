import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { summaryReport } from "@/domain/reports";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin"], "report.view_all");
  if (error) return error;
  const data = await summaryReport();
  return ok({ ok: true, ...data });
}
