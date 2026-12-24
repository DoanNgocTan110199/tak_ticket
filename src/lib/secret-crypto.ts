import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

/**
 * Mã hoá bí mật lưu DB (AppSetting, secret MFA) bằng AES-256-GCM,
 * khoá dẫn xuất từ STATION_UI_SECRET. Cùng định dạng enc:v1: như trước.
 * Production thiếu STATION_UI_SECRET thì từ chối thay vì dùng khoá dev.
 */
const ENC_PREFIX = "enc:v1:";

function encKey(): Buffer {
  const secret = process.env.STATION_UI_SECRET?.trim();
  if (!secret && process.env.NODE_ENV === "production") {
    throw new Error("Thiếu STATION_UI_SECRET ở production — không mã hoá/giải mã bí mật bằng khoá mặc định");
  }
  return createHash("sha256").update(secret || "tak-ticket-dev-secret").digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", encKey(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ENC_PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}

export function decryptSecret(stored: string): string | null {
  if (!stored.startsWith(ENC_PREFIX)) return stored;
  try {
    const buf = Buffer.from(stored.slice(ENC_PREFIX.length), "base64");
    const d = createDecipheriv("aes-256-gcm", encKey(), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null; // đổi STATION_UI_SECRET → không giải mã được, coi như chưa nhập
  }
}
