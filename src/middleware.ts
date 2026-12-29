import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "./lib/authToken";

// Route GIU CONG KHAI (khong co cookie trinh duyet):
// - /login: trang dang nhap
// - /api/auth/*: cac route dang nhap (gui ma, xac minh, dang xuat, me)
// - /api/facebook/oauth/callback: Meta chuyen huong sau Facebook Login; route tu kiem state mot lan luu phia may chu
// - /api/webhooks/facebook: Meta goi den (GET xac minh + POST nhan tin)
// - /api/zalo/incoming: sidecar Zalo goi den, tu xac thuc bang header x-zalo-sidecar-secret
// - /api/cron/reconcile-auto-orders: Vercel Cron goi den, tu xac thuc bang
//   CRON_SECRET trong route (xem src/app/api/cron/reconcile-auto-orders/route.ts)
// - /api/cron/backfill-conversations: backfill hoi thoai 5 ngay, tu xac thuc
//   bang CRON_SECRET trong route (xem src/app/api/cron/backfill-conversations/route.ts)
// - /api/cron/resubscribe-webhook: dang ky lai Trang nhan webhook Meta,
//   tu xac thuc bang CRON_SECRET trong route
//   (xem src/app/api/cron/resubscribe-webhook/route.ts)
// - /api/cron/webhook-health: kiem tra sang xem Meta co day tin thang ve
//   app hay khong, tu xac thuc bang CRON_SECRET trong route
//   (xem src/app/api/cron/webhook-health/route.ts)
// - /api/cron/find-customer: chan doan chi doc tim khach theo ten (phuc vu
//   dieu tra tin nhan can dong bo tay moi thay), tu xac thuc bang
//   CRON_SECRET trong route
//   (xem src/app/api/cron/find-customer/route.ts)
// - /api/cron/spx-tracking-health: chan doan chi doc + 1 phep thu tra hanh
//   trinh SPX that (vi sao cot Hanh trinh khong cap nhat), tu xac thuc bang
//   CRON_SECRET trong route
//   (xem src/app/api/cron/spx-tracking-health/route.ts)
// - /api/cron/spx-tracking-refresh: lam moi hanh trinh SPX hang ngay cho don
//   dang van chuyen, tu xac thuc bang CRON_SECRET trong route
//   (xem src/app/api/cron/spx-tracking-refresh/route.ts)
// - /api/public/landi-order: form dat hang landi giavikinhmon.vercel.app
//   goi den, route tu kiem tra Origin allowlist + honeypot + rate-limit
//   va tinh lai gia phia server (xem src/app/api/public/landi-order/route.ts)
// Tat ca page va route API con lai deu doi phien dang nhap hop le.
// The two diagnostic crons (find-customer, spx-tracking-health) are in
// this set too: middleware lets them through ONLY so the route can
// authenticate CRON_SECRET itself (fail-closed in cronAuth); no data is
// public without that secret. Upload downloads are token-gated in-route
// (Meta fetches them without a browser cookie).
const PUBLIC_EXACT = new Set(["/login", "/api/facebook/oauth/callback", "/api/webhooks/facebook", "/api/zalo/incoming", "/api/cron/reconcile-auto-orders", "/api/cron/backfill-conversations", "/api/cron/resubscribe-webhook", "/api/cron/webhook-health", "/api/cron/find-customer", "/api/cron/spx-tracking-health", "/api/cron/spx-tracking-refresh", "/api/public/landi-order"]);
const PUBLIC_PREFIX = ["/api/auth/"];

// Route MIEN chong CSRF (co co che xac thuc rieng, khong qua cookie
// trinh duyet): webhook Facebook (chu ky HMAC) va Zalo incoming (secret
// cua sidecar). Moi route /api/* con lai, ke ca /api/auth/* (dang nhap/
// dang xuat), deu phai qua kiem tra Origin/Referer.
// Cron routes authenticate with CRON_SECRET, not the browser cookie, so
// CSRF origin checks do not apply to them either.
const CSRF_EXEMPT = new Set(["/api/webhooks/facebook", "/api/zalo/incoming", "/api/cron/reconcile-auto-orders", "/api/cron/backfill-conversations", "/api/cron/resubscribe-webhook", "/api/cron/webhook-health", "/api/cron/find-customer", "/api/cron/spx-tracking-health", "/api/cron/spx-tracking-refresh", "/api/public/landi-order"]);
const CSRF_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// Chuan hoa host de so sanh origin: 127.0.0.1 / ::1 / localhost la cung
// 1 origin khi chay local. KHONG dung req.nextUrl.host — Next.js dev
// server luon tra "localhost:3000" o do du request toi bang 127.0.0.1 hay
// IP Tailscale (da kiem chung 04/12: Origin dung IP van bi 403 oan);
// phai dung header Host that cua request.
function canonicalHost(value: string | null): string | null {
  if (!value) return null;
  try {
    const u = new URL(value.includes("://") ? value : `http://${value}`);
    let name = u.hostname.toLowerCase();
    if (name === "127.0.0.1" || name === "::1") name = "localhost";
    return `${name}:${u.port || "80"}`;
  } catch {
    return null;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // M3 (dot Vercel 04/12): chan CSRF — request thay doi du lieu toi /api/*
  // phai co Origin hoac Referer cung origin voi app. Chay truoc ca kiem
  // tra public vi /api/auth/* (dang nhap/dang xuat) cung can duoc bao ve.
  // Extension Edge khong goi API qua HTTP (chi postMessage) nen khong anh
  // huong; fetch tu trinh duyet luon gui Origin voi POST.
  if (
    pathname.startsWith("/api/") &&
    CSRF_METHODS.has(req.method) &&
    !CSRF_EXEMPT.has(pathname)
  ) {
    // So sanh Origin/Referer voi header Host that (localhost, 127.0.0.1,
    // IP Tailscale 100.74.152.65:3000, sau nay la domain Vercel — khong
    // hardcode). Thieu ca 2 hoac lech host deu chan.
    const host = canonicalHost(req.headers.get("host") || req.nextUrl.host);
    const origin = canonicalHost(req.headers.get("origin"));
    const referer = canonicalHost(req.headers.get("referer"));
    if (origin !== host && referer !== host) {
      return NextResponse.json(
        { error: "Yêu cầu bị chặn: origin không hợp lệ." },
        { status: 403 }
      );
    }
  }
  if (
    PUBLIC_EXACT.has(pathname) ||
    PUBLIC_PREFIX.some((p) => pathname.startsWith(p)) ||
    (req.method === "GET" && /^\/api\/upload\/[0-9a-f-]{36}$/i.test(pathname))
  ) {
    return NextResponse.next();
  }
  const startedAt = performance.now();
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  const res = NextResponse.next();
  res.headers.set(
    "Server-Timing",
    `middleware;dur=${(performance.now() - startedAt).toFixed(1)}`
  );
  return res;
}

export const config = {
  // Skip static assets entirely (no session check for files that carry
  // no user data); everything else, including all /api/*, is checked.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|manifest.webmanifest|carriers/).*)",
  ],
};


