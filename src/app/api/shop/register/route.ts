import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { customerCode } from "@/lib/ids";
import { attachSession, encodeSession } from "@/lib/session";
import { fail, readJson } from "@/lib/json";
import { writeAudit, clientIp } from "@/lib/audit";

export async function POST(req: NextRequest) {
  const body = await readJson(req);
  const name = String(body.name || "").trim();
  const username = String(body.username || body.phone || "").trim();
  const password = String(body.password || "");
  if (!name || !username || !password) return fail("name, username, password bắt buộc");
  const exists = await prisma.user.findUnique({ where: { username } });
  if (exists) return fail("Tài khoản đã tồn tại");
  const customer = await prisma.customer.create({
    data: {
      code: customerCode(),
      name,
      phone: body.phone ? String(body.phone) : username,
      email: body.email ? String(body.email) : null,
    },
  });
  const user = await prisma.user.create({
    data: {
      username,
      passwordHash: hashPassword(password),
      name,
      role: "customer",
      customerId: customer.id,
    },
  });
  const token = await encodeSession({
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    siteId: null,
    agentId: null,
    customerId: customer.id,
  });
  await writeAudit({ action: "customer_register", entity: "Customer", entityId: customer.id, ip: clientIp(req), detail: { username: user.username } }).catch(() => undefined);
  const res = NextResponse.json({ ok: true, customer, user: { username: user.username, role: user.role } });
  attachSession(res, token);
  return res;
}
