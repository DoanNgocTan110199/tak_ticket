import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { reconciliation } from "@/domain/reports";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin"], "report.view_all");
  if (error) return error;
  const data = await reconciliation();
  return ok({ ok: true, ...data });
}
