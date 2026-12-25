import { NextRequest, NextResponse } from "next/server";
import { decodeSession } from "@/lib/session";

// /my-tickets tự xử lý trạng thái chưa đăng nhập; manifest/robots/sitemap/sw/icon
// phải công khai để SEO và PWA hoạt động (không chứa dữ liệu vé).
const PUBLIC_PAGES = new Set([
  "/login",
  "/shop",
  "/my-tickets",
  "/manifest.webmanifest",
  "/robots.txt",
  "/sitemap.xml",
  "/sw.js",
  "/icon.svg",
]);
const PUBLIC_API = [
  "/api/auth/login",
  "/api/shop/products",
  "/api/shop/register",
  "/api/face/",
  "/api/payments/webhook/",
];

function isPublicApi(pathname: string) {
  return PUBLIC_API.some((p) => pathname === p || pathname.startsWith(p));
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/_next") || pathname === "/favicon.ico") return NextResponse.next();
  if (isPublicApi(pathname)) return NextResponse.next();
  if (PUBLIC_PAGES.has(pathname) || pathname.startsWith("/shop/")) return NextResponse.next();

  let session = null;
  try {
    session = await decodeSession(req.cookies.get("tak_ticket_session")?.value);
  } catch {
    // Production thiếu secret phiên: không xác thực được bất kỳ phiên nào
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ ok: false, error: "Máy chủ chưa cấu hình khoá phiên đăng nhập" }, { status: 503 });
    }
    return NextResponse.redirect(new URL("/login", req.url));
  }
  if ((session as { mfaState?: string } | null)?.mfaState === "enroll") {
    const allowed =
      pathname === "/mfa" ||
      pathname.startsWith("/api/auth/mfa") ||
      pathname === "/api/auth/me" ||
      pathname === "/api/auth/logout";
    if (!allowed) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { ok: false, error: "Cần cài đặt xác thực hai lớp trước", mfaEnrollRequired: true },
          { status: 403 },
        );
      }
      return NextResponse.redirect(new URL("/mfa", req.url));
    }
  }
  if ((session as { pwdState?: string } | null)?.pwdState === "change") {
    const allowed =
      pathname === "/change-password" ||
      pathname === "/api/auth/change-password" ||
      pathname === "/api/auth/me" ||
      pathname === "/api/auth/logout";
    if (!allowed) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { ok: false, error: "Cần đổi mật khẩu tạm trước khi dùng hệ thống", mustChangePassword: true },
          { status: 403 },
        );
      }
      return NextResponse.redirect(new URL("/change-password", req.url));
    }
  }
  if (pathname.startsWith("/api/")) {
    if (session) return NextResponse.next();
    if (req.headers.get("x-station-token") || req.headers.get("authorization")) {
      return NextResponse.next();
    }
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  if (!session) {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
