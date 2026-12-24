import { NextRequest, NextResponse } from "next/server";
import { decodeSession } from "@/lib/session";

const PUBLIC_PAGES = new Set(["/login", "/shop"]);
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

  const session = await decodeSession(req.cookies.get("tak_ticket_session")?.value);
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
