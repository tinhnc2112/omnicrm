import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "./lib/authToken";

// Route GIU CONG KHAI (khong co cookie trinh duyet):
// - /login: trang dang nhap
// - /api/auth/*: cac route dang nhap (gui ma, xac minh, dang xuat, me)
// - /api/webhooks/facebook: Meta goi den (GET xac minh + POST nhan tin)
// - /api/zalo/incoming: sidecar Zalo goi den, tu xac thuc bang header x-zalo-sidecar-secret
// Tat ca page va route API con lai deu doi phien dang nhap hop le.
const PUBLIC_EXACT = new Set(["/login", "/api/webhooks/facebook", "/api/zalo/incoming"]);
const PUBLIC_PREFIX = ["/api/auth/"];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC_EXACT.has(pathname) || PUBLIC_PREFIX.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
