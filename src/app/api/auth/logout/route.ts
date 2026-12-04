import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, sessionTokenHash } from "@/lib/authToken";
import { getPrisma } from "@/lib/prisma";

export async function POST(req: NextRequest) {
  // M1 (dot Vercel 04/12): thu hoi phien trong bang Neon `sessions` truoc
  // khi xoa cookie — token cu se bi verifySession tu choi ngay, khong con
  // dung duoc toi 7 ngay nhu truoc. Khong co dong trong DB (phien cu) thi
  // chi xoa cookie; loi DB thi van xoa cookie va ghi log.
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) {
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
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
