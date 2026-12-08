import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, invalidateSessionCache, sessionTokenHash } from "@/lib/authToken";
import { getPrisma } from "@/lib/prisma";

export async function POST(req: NextRequest) {
  // M1 (dot Vercel 04/12): thu hoi phien trong bang Neon `sessions` truoc
  // khi xoa cookie — token cu se bi verifySession tu choi ngay, khong con
  // dung duoc toi 7 ngay nhu truoc. Khong co dong trong DB (phien cu) thi
  // chi xoa cookie; loi DB thi van xoa cookie va ghi log.
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) {
    await invalidateSessionCache(token).catch(() => {});
    try {
      const prisma = getPrisma();
      await prisma.session.updateMany({
        where: { tokenHash: await sessionTokenHash(token) },
        data: { revokedAt: new Date() },
      });
    } catch (e) {
      console.error("Lỗi thu hồi phiên khi đăng xuất:", e);
    }
  }
  const res = NextResponse.json({ ok: true });
  // Clear with the same flags the cookie was set with (verify-code):
  // httpOnly + sameSite=lax + secure on HTTPS/production, expired now.
  const isHttps =
    req.nextUrl.protocol === "https:" ||
    req.headers.get("x-forwarded-proto") === "https";
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: isHttps || process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  });
  return res;
}
