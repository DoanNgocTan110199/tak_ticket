import { NextRequest } from "next/server";
import { requireAccess, siteScope } from "@/lib/rbac/policy";
import { summaryReport } from "@/domain/reports";
import { ok } from "@/lib/json";

/** RBAC-3: báo cáo theo điểm — quản lý điểm/kế toán/thu ngân xem phạm vi site mình ở enforce. */
export async function GET(req: NextRequest) {
  const { actor, error, access } = await requireAccess(req, ["admin"], "report.view_site");
  if (error) return error;
  let siteIds = await siteScope(req, actor!, access, "Report");
  const wanted = req.nextUrl.searchParams.get("siteId");
  if (wanted) siteIds = siteIds ? siteIds.filter((id) => id === wanted) : [wanted];
  const data = await summaryReport(undefined, undefined, siteIds);
  return ok({ ok: true, siteIds, ...data });
}
