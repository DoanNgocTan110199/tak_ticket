import { NextRequest, NextResponse } from "next/server";
import { readSessionFromRequest, type SessionUser } from "@/lib/session";
import { prisma } from "@/lib/db";
import { findStationByToken } from "@/lib/station";
import { writeAudit, clientIp, auditAccessDenied } from "@/lib/audit";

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
  if (session) {
    // RBAC-5: không tin role đóng băng trong cookie 12h — đọc trạng thái hiện tại.
    // Khóa tài khoản/hạ quyền/reset mật khẩu/MFA tăng tokenVersion -> phiên cũ chết ngay.
    const user = await prisma.user.findUnique({ where: { id: session.id } }).catch(() => null);
    if (!user || !user.active) return null;
    if ((session.tokenVersion ?? 0) !== user.tokenVersion) return null;
    return {
      mfaState: session.mfaState,
      pwdState: user.mustChangePassword ? "change" : "ok",
      tokenVersion: user.tokenVersion,
      id: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
      siteId: user.siteId,
      agentId: user.agentId,
      customerId: user.customerId,
    };
  }
  const raw = extractStationToken(req);
  if (raw) {
    // RBAC-5: credential riêng từng trạm/làn, quyền tối thiểu, audit truy được trạm.
    const cred = await findStationByToken(raw).catch(() => null);
    if (cred) {
      return {
        mfaState: "ok", pwdState: "ok", tokenVersion: 0,
        id: `station:${cred.id}`, username: `station:${cred.name}`, name: cred.name,
        role: "operator", siteId: cred.siteId, agentId: null, customerId: null,
        stationId: cred.id, laneId: cred.laneId,
      };
    }
    if (hasValidStationToken(req)) {
      // Token dùng chung cũ: chuyển đổi có cảnh báo, tắt bằng STATION_LEGACY_TOKEN=off
      // sau khi mọi trạm đã có credential riêng (Đoàn chốt ngày tắt).
      if (process.env.STATION_LEGACY_TOKEN?.trim().toLowerCase() === "off") return null;
      const legacy: SessionUser = {
        mfaState: "ok", pwdState: "ok", tokenVersion: 0,
        id: "token", username: "station", name: "Station token (cũ)",
        role: "tech", siteId: null, agentId: null, customerId: null,
      };
      await writeAudit({ actor: legacy, action: "station_legacy_token_used", entity: "StationCredential", ip: clientIp(req), detail: { note: "Token dùng chung cũ, cần cấp credential riêng từng trạm" } }).catch(() => undefined);
      return legacy;
    }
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
  if (actor.pwdState === "change") {
    return { actor, error: NextResponse.json({ ok: false, error: "Cần đổi mật khẩu tạm trước khi dùng hệ thống", mustChangePassword: true }, { status: 403 }) };
  }
  if (!hasRole(actor, roles)) {
    await auditAccessDenied(req, actor, "legacy.role", { legacyRoles: roles });
    return { actor, error: forbidden() };
  }
  return { actor, error: null as NextResponse | null };
}
