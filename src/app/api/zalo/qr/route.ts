import { NextResponse } from "next/server";

const SIDECAR_URL = (process.env.ZALO_SIDECAR_URL || "http://127.0.0.1:3839").replace(/\/$/, "");

export async function GET() {
  try {
    const res = await fetch(`${SIDECAR_URL}/qr`, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!res.ok) {
      return NextResponse.json(
        { error: "Chưa có mã QR — bấm kết nối Zalo để tạo mã mới" },
        { status: 404 }
      );
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return new NextResponse(buf, {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Không gọi được sidecar Zalo (cổng 3839)" },
      { status: 503 }
    );
  }
}
