import { NextRequest } from "next/server";
import { requireRoles } from "@/lib/api-auth";
import { reconciliation } from "@/domain/reports";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const { error } = await requireRoles(req, ["admin"]);
  if (error) return error;
  const data = await reconciliation();
  return ok({ ok: true, ...data });
}
