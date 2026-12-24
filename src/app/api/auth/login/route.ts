import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import { attachSession, encodeSession } from "@/lib/session";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, readJson } from "@/lib/json";
import { NextResponse } from "next/server";
import { rateKey, rateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const limited = rateLimit(rateKey(req, "login"), 20);
  if (!limited.ok) return fail("Quá nhiều lần đăng nhập", 429);
  const body = await readJson(req);
  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  const user = await prisma.user.findUnique({ where: { username } });
  if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
    return fail("Sai tài khoản hoặc mật khẩu", 401);
  }
  const token = await encodeSession({
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    siteId: user.siteId,
    agentId: user.agentId,
    customerId: user.customerId,
  });
  const res = NextResponse.json({
    ok: true,
    user: { id: user.id, username: user.username, name: user.name, role: user.role, siteId: user.siteId },
  });
  attachSession(res, token);
  await writeAudit({
    actor: { ...user, agentId: user.agentId, customerId: user.customerId, siteId: user.siteId },
    action: "login",
    entity: "User",
    entityId: user.id,
    ip: clientIp(req),
  });
  return res;
}

export const GET = POST;
