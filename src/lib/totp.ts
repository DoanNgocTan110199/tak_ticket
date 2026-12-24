import { createHmac, randomBytes, timingSafeEqual } from "crypto";

/** TOTP chuẩn RFC 6238 (HMAC-SHA1, 6 số, chu kỳ 30 giây) — không thêm dependency. */

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch);
    if (idx < 0) throw new Error("Secret TOTP không hợp lệ");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Secret 160-bit dạng base32 để nhập vào ứng dụng xác thực. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpCode(secretBase32: string, atMs: number = Date.now(), stepSec = 30): string {
  const counter = Math.floor(atMs / 1000 / stepSec);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", base32Decode(secretBase32)).update(msg).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

/** Chấp nhận lệch một chu kỳ (±30 giây) do đồng hồ điện thoại. */
export function verifyTotp(secretBase32: string, code: string, atMs: number = Date.now()): boolean {
  const clean = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  try {
    for (const drift of [-30_000, 0, 30_000]) {
      const expected = totpCode(secretBase32, atMs + drift);
      if (timingSafeEqual(Buffer.from(expected), Buffer.from(clean))) return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function otpauthUri(input: { username: string; secret: string; issuer?: string }): string {
  const issuer = input.issuer || "TAK Ticket";
  const label = encodeURIComponent(`${issuer}:${input.username}`);
  const params = new URLSearchParams({
    secret: input.secret,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
