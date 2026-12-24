import { NextRequest, NextResponse } from "next/server";
import { readSessionFromRequest, type SessionUser } from "@/lib/session";

export function getStationToken(): string {
  return process.env.STATION_API_TOKEN?.trim() || "";
}

export function extractStationToken(req: NextRequest): string | null {
  return (
    req.headers.get("x-station-token") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    null
  );
}

export function hasValidStationToken(req: NextRequest): boolean {
  const expected = getStationToken();
  if (!expected) return false;
  const got = extractStationToken(req);
  return !!got && got === expected;
}

export async function getActor(req: NextRequest): Promise<SessionUser | null> {
  const session = await readSessionFromRequest(req);
  if (session) return session;
  if (hasValidStationToken(req)) {
    return {
      mfaState: "ok",
      id: "token",
      username: "station",
      name: "Station token",
      role: "tech",
      siteId: null,
      agentId: null,
      customerId: null,
    };
  }
  return null;
}

export function unauthorized(message = "unauthorized") {
  return NextResponse.json({ ok: false, error: message }, { status: 401 });
}

export function forbidden(message = "forbidden") {
  return NextResponse.json({ ok: false, error: message }, { status: 403 });
}

export function hasRole(actor: SessionUser | null, roles: string[]) {
  if (!actor) return false;
  return roles.includes(actor.role);
}

export async function requireRoles(req: NextRequest, roles: string[]) {
  const actor = await getActor(req);
  if (!actor) return { actor: null as SessionUser | null, error: unauthorized() };
  if (actor.mfaState === "enroll") {
    return {
      actor,
      error: NextResponse.json(
        { ok: false, error: "Cần cài đặt xác thực hai lớp trước khi dùng chức năng này", mfaEnrollRequired: true },
        { status: 403 },
      ),
    };
  }
  if (!hasRole(actor, roles)) return { actor, error: forbidden() };
  return { actor, error: null as NextResponse | null };
}
