import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/db";

/** RBAC-5: credential riêng từng trạm/làn. DB chỉ lưu hash, token rõ hiện một lần. */
export function hashStationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
export function generateStationToken(): string {
  return `st_${randomBytes(24).toString("base64url")}`;
}
/** Quyền tối thiểu của trạm: soát vé, mở barrier làn mình, snapshot/sync offline. */
export const STATION_PERMISSIONS = ["ticket.view", "gate.validate", "gate.manual_open", "offline.sync"];

export async function findStationByToken(token: string) {
  if (!token.startsWith("st_")) return null;
  const cred = await prisma.stationCredential.findUnique({ where: { tokenHash: hashStationToken(token) } });
  if (!cred || !cred.active || cred.revokedAt) return null;
  // Cập nhật lastUsedAt không chặn luồng soát vé nếu lỗi ghi.
  prisma.stationCredential.update({ where: { id: cred.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  return cred;
}
