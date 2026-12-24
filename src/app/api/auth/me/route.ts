import { NextRequest } from "next/server";
import { getActor, unauthorized } from "@/lib/api-auth";
import { ok } from "@/lib/json";

export async function GET(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor) return unauthorized();
  return ok({ ok: true, user: actor });
}
