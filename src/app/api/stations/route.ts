import { NextRequest } from "next/server";
import { requireAccess } from "@/lib/rbac/policy";
import { prisma } from "@/lib/db";
import { generateStationToken, hashStationToken } from "@/lib/station";
import { writeAudit, clientIp } from "@/lib/audit";
import { fail, ok, readJson } from "@/lib/json";

/** RBAC-5: cấp/thu hồi/đổi credential riêng từng trạm/làn. Token rõ hiện một lần. */
export async function GET(req: NextRequest) {
  const { error } = await requireAccess(req, ["admin", "tech"], "station.manage");
  if (error) return error;
  const items = await prisma.stationCredential.findMany({
    select: { id: true, name: true, siteId: true, laneId: true, active: true, lastUsedAt: true, revokedAt: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  return ok({ items });
}

export async function POST(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "tech"], "station.manage");
  if (error) return error;
  const body = await readJson(req);
  const name = String(body.name || "").trim();
  if (!name) return fail("Tên trạm bắt buộc");
  const token = generateStationToken();
  const item = await prisma.stationCredential.create({
    data: {
      name,
      siteId: body.siteId ? String(body.siteId) : null,
      laneId: body.laneId ? String(body.laneId) : null,
      tokenHash: hashStationToken(token),
    },
  });
  await writeAudit({ actor, action: "station_credential_create", entity: "StationCredential", entityId: item.id, ip: clientIp(req), detail: { name, siteId: item.siteId, laneId: item.laneId } });
  return ok({ ok: true, item: { id: item.id, name: item.name, siteId: item.siteId, laneId: item.laneId }, token, note: "Token chỉ hiện một lần, cấu hình vào trạm ngay" });
}

export async function PATCH(req: NextRequest) {
  const { actor, error } = await requireAccess(req, ["admin", "tech"], "station.manage");
  if (error) return error;
  const body = await readJson(req);
  const id = String(body.id || "");
  const cred = await prisma.stationCredential.findUnique({ where: { id } });
  if (!cred) return fail("Không tìm thấy credential trạm", 404);
  if (body.action === "revoke") {
    await prisma.stationCredential.update({ where: { id }, data: { active: false, revokedAt: new Date() } });
    await writeAudit({ actor, action: "station_credential_revoke", entity: "StationCredential", entityId: id, ip: clientIp(req), detail: { name: cred.name } });
    return ok({ ok: true, revoked: true });
  }
  if (body.action === "rotate") {
    const token = generateStationToken();
    await prisma.stationCredential.update({ where: { id }, data: { tokenHash: hashStationToken(token), active: true, revokedAt: null } });
    await writeAudit({ actor, action: "station_credential_rotate", entity: "StationCredential", entityId: id, ip: clientIp(req), detail: { name: cred.name } });
    return ok({ ok: true, token, note: "Token mới chỉ hiện một lần, token cũ hết hiệu lực ngay" });
  }
  return fail("action phải là revoke hoặc rotate", 400);
}
