import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { verifyLoginCode } from "@/lib/auth";
import { signSession, SESSION_COOKIE, SESSION_DAYS } from "@/lib/authToken";
import { getPrisma } from "@/lib/prisma";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body?.email || "");
    const code = String(body?.code || "");
    const result = await verifyLoginCode(email, code);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, remaining: result.remaining },
        { status: result.status }
      );
    }
    const token = await signSession(email);
    if (!token) {
      return NextResponse.json(
        {
          error:
            "Lỗi cấu hình hệ thống. Vui lòng liên hệ quản trị viên hệ thống.",
        },
        { status: 503 }
      );
    }
    // M1 (dot Vercel 04/12): ghi phien vao bang Neon `sessions` de thu hoi
    // duoc khi dang xuat (chi luu SHA-256 cua token, khong luu token tran).
    // Ghi that bai thi khong cap cookie — phien khong co trong DB se bi
    // verifySession tu choi ngay (fail closed), nen khong duoc cap phien
    // "mo coi" khong thu hoi duoc.
    try {
      const prisma = getPrisma();
      await prisma.session.create({
        data: {
          tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
          email: email.trim().toLowerCase(),
          expiresAt: new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000),
        },
      });
      // Don dep best-effort: xoa phien da het han, khong chan dang nhap.
      prisma.session
        .deleteMany({ where: { expiresAt: { lt: new Date() } } })
        .catch(() => {});
    } catch (e) {
      console.error("Lỗi ghi phiên đăng nhập vào Neon:", e);
      return NextResponse.json(
        { error: "Không tạo được phiên đăng nhập. Vui lòng thử lại sau." },
        { status: 503 }
      );
    }
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_DAYS * 24 * 3600,
    });
    return res;
  } catch (e) {
    console.error("Lỗi verify-code:", e);
    return NextResponse.json({ error: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau." }, { status: 500 });
  }
}
