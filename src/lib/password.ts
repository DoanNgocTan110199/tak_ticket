import { randomBytes, scryptSync, timingSafeEqual } from "crypto";

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const got = scryptSync(password, salt, 32);
  const want = Buffer.from(hash, "hex");
  if (got.length !== want.length) return false;
  return timingSafeEqual(got, want);
}

const WEAK = new Set(["123456","12345678","123456789","password","password123","admin123","cashier123","operator123","tech123","agent123","customer123","qwerty123","11111111","00000000"]);
/** RBAC-5: chính sách mật khẩu tối thiểu cho tài khoản nhân viên/khách. */
export function passwordPolicyError(password: string, username = ""): string | null {
  if (password.length < 8) return "Mật khẩu tối thiểu 8 ký tự";
  if (WEAK.has(password.toLowerCase())) return "Mật khẩu quá yếu/dễ đoán, chọn mật khẩu khác";
  if (username && password.toLowerCase() === username.toLowerCase()) return "Mật khẩu không được trùng tên đăng nhập";
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return "Mật khẩu cần cả chữ và số";
  return null;
}
/** Mật khẩu tạm ngẫu nhiên hiện một lần khi cấp tài khoản, bắt đổi lần đầu. */
export function generateTempPassword(): string {
  return `Tk${randomBytes(9).toString("base64url")}9`;
}
