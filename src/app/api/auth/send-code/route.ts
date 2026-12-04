import { NextRequest, NextResponse } from "next/server";
import { requestLoginCode } from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const result = await requestLoginCode(String(body?.email || ""));
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ ok: true, message: "Đã gửi mã về Gmail của bạn." });
  } catch (e) {
    console.error("Lỗi send-code:", e);
    return NextResponse.json({ error: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau." }, { status: 500 });
  }
}
