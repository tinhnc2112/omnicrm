import { NextRequest, NextResponse } from "next/server";
import { verifyLoginCode } from "@/lib/auth";
import { signSession, SESSION_COOKIE, SESSION_DAYS } from "@/lib/authToken";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body?.email || "");
    const code = String(body?.code || "");
    const result = verifyLoginCode(email, code);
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
