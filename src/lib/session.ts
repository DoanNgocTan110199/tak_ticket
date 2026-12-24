import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";

export const SESSION_COOKIE = "tak_ticket_session";
const MAX_AGE = 12 * 60 * 60;

export type SessionUser = {
  /** "enroll": phiên hạn chế, chỉ cài đặt MFA; vắng mặt/"ok": phiên đầy đủ */
  mfaState?: "enroll" | "ok";
  /** RBAC-5: "change" = phiên hạn chế, phải đổi mật khẩu trước khi dùng hệ thống */
  pwdState?: "change" | "ok";
  /** RBAC-5: khớp User.tokenVersion, lệch là phiên đã bị thu hồi */
  tokenVersion?: number;
  /** RBAC-5: credential trạm (actor trạm, không phải user) */
  stationId?: string | null;
  laneId?: string | null;
  id: string;
  username: string;
  name: string;
  role: string;
  siteId: string | null;
  agentId: string | null;
  customerId: string | null;
};

/**
 * Khoá ký phiên: SESSION_SECRET hoặc STATION_UI_SECRET.
 * Production thiếu khoá đủ mạnh (>= 32 ký tự) thì từ chối ký/xác thực phiên,
 * không rơi về giá trị mặc định. Dev/test vẫn chạy bằng khoá dev.
 */
export function sessionSecret(): string {
  const value = process.env.SESSION_SECRET?.trim() || process.env.STATION_UI_SECRET?.trim() || "";
  if (process.env.NODE_ENV === "production") {
    if (value.length < 32) {
      throw new Error(
        "Thiếu SESSION_SECRET/STATION_UI_SECRET đủ mạnh (>= 32 ký tự) ở production — từ chối tạo phiên đăng nhập",
      );
    }
    return value;
  }
  return value || "dev-ticket-secret";
}

function secret() {
  return sessionSecret();
}

function toHex(buf: ArrayBuffer) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacHex(message: string) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

export async function encodeSession(user: SessionUser): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  const payload = Buffer.from(JSON.stringify({ ...user, exp })).toString("base64url");
  const sig = await hmacHex(payload);
  return `${payload}.${sig}`;
}

export async function decodeSession(value: string | undefined | null): Promise<SessionUser | null> {
  if (!value) return null;
  const [payload, sig] = value.split(".");
  if (!payload || !sig) return null;
  const expected = await hmacHex(payload);
  if (expected !== sig) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SessionUser & {
      exp?: number;
    };
    if (!data.exp || data.exp * 1000 <= Date.now()) return null;
    return {
      mfaState: data.mfaState === "enroll" ? "enroll" : "ok",
      pwdState: data.pwdState === "change" ? "change" : "ok",
      tokenVersion: typeof data.tokenVersion === "number" ? data.tokenVersion : 0,
      stationId: data.stationId ?? null,
      laneId: data.laneId ?? null,
      id: data.id,
      username: data.username,
      name: data.name,
      role: data.role,
      siteId: data.siteId ?? null,
      agentId: data.agentId ?? null,
      customerId: data.customerId ?? null,
    };
  } catch {
    return null;
  }
}

export function attachSession(res: NextResponse, token: string) {
  res.cookies.set({
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export function clearSession(res: NextResponse) {
  res.cookies.set({
    name: SESSION_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function readSessionFromRequest(req: NextRequest): Promise<SessionUser | null> {
  return decodeSession(req.cookies.get(SESSION_COOKIE)?.value);
}

export async function readSession(): Promise<SessionUser | null> {
  const jar = await cookies();
  return decodeSession(jar.get(SESSION_COOKIE)?.value);
}
