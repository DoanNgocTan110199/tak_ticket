import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/secret-crypto";
import { generateTotpSecret, otpauthUri, verifyTotp } from "@/lib/totp";

/** Vai trò bắt buộc MFA theo SRS mục 5; thu ngân được tự bật (tùy site). */
export const MFA_REQUIRED_ROLES = ["admin", "tech"];
export const MFA_ENROLLABLE_ROLES = ["admin", "tech", "cashier"];

export function mfaRequiredForRole(role: string): boolean {
  return MFA_REQUIRED_ROLES.includes(role);
}

type MfaUser = {
  role: string;
  mfaEnabled: boolean;
  mfaSecretEnc: string | null;
};

/** Đã enroll xong = đã bật và có secret giải mã được. */
export function mfaEnrolled(user: MfaUser): boolean {
  return user.mfaEnabled && !!user.mfaSecretEnc && decryptSecret(user.mfaSecretEnc) != null;
}

/**
 * Trạng thái MFA khi đăng nhập bằng mật khẩu đúng:
 * - "verify": đã enroll, phải nhập mã TOTP mới có phiên đầy đủ
 * - "enroll": vai trò bắt buộc nhưng chưa enroll, phiên hạn chế để cài đặt
 * - "ok": không yêu cầu thêm
 */
export function mfaLoginState(user: MfaUser): "verify" | "enroll" | "ok" {
  if (mfaEnrolled(user)) return "verify";
  if (mfaRequiredForRole(user.role)) return "enroll";
  return "ok";
}

export function verifyUserTotp(user: MfaUser, code: string): boolean {
  if (!user.mfaSecretEnc) return false;
  const secret = decryptSecret(user.mfaSecretEnc);
  return !!secret && verifyTotp(secret, code);
}

/** Bắt đầu enroll: sinh secret chờ xác nhận. Secret rõ chỉ trả về đúng lần này. */
export async function startMfaEnroll(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!MFA_ENROLLABLE_ROLES.includes(user.role)) {
    return { ok: false as const, error: "Vai trò này không dùng xác thực hai lớp" };
  }
  const secret = generateTotpSecret();
  await prisma.user.update({
    where: { id: userId },
    data: { mfaPendingSecretEnc: encryptSecret(secret) },
  });
  return {
    ok: true as const,
    secret,
    otpauthUri: otpauthUri({ username: user.username, secret }),
  };
}

/** Xác nhận mã đầu tiên: đúng mới bật MFA, sai thì giữ nguyên chưa bật. */
export async function confirmMfaEnroll(userId: string, code: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!user.mfaPendingSecretEnc) {
    return { ok: false as const, error: "Chưa bắt đầu cài đặt xác thực hai lớp" };
  }
  const secret = decryptSecret(user.mfaPendingSecretEnc);
  if (!secret || !verifyTotp(secret, code)) {
    return { ok: false as const, error: "Mã xác thực không đúng, thử lại với mã mới trên ứng dụng" };
  }
  await prisma.user.update({
    where: { id: userId },
    data: { mfaEnabled: true, mfaSecretEnc: user.mfaPendingSecretEnc, mfaPendingSecretEnc: null },
  });
  return { ok: true as const };
}

/** Tự tắt MFA: phải nhập đúng mã hiện tại. Vai trò bắt buộc không tự tắt được. */
export async function disableOwnMfa(userId: string, code: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (mfaRequiredForRole(user.role)) {
    return { ok: false as const, error: "Vai trò này bắt buộc xác thực hai lớp, liên hệ quản trị để đặt lại" };
  }
  if (!verifyUserTotp(user, code)) {
    return { ok: false as const, error: "Mã xác thực không đúng" };
  }
  await prisma.user.update({
    where: { id: userId },
    data: { mfaEnabled: false, mfaSecretEnc: null, mfaPendingSecretEnc: null, tokenVersion: { increment: 1 } },
  });
  return { ok: true as const };
}

/** Quản trị đặt lại MFA cho người khác (mất điện thoại): lần đăng nhập sau phải enroll lại. */
export async function resetUserMfa(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return { ok: false as const, error: "Không tìm thấy tài khoản" };
  await prisma.user.update({
    where: { id: userId },
    data: {
      mfaEnabled: mfaRequiredForRole(user.role),
      mfaSecretEnc: null,
      mfaPendingSecretEnc: null,
      // RBAC-5: reset MFA thu hồi mọi phiên cũ ngay.
      tokenVersion: { increment: 1 },
    },
  });
  return { ok: true as const, username: user.username };
}
