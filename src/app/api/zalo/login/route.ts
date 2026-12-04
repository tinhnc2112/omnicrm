import { NextResponse } from "next/server";

const SIDECAR_URL = (process.env.ZALO_SIDECAR_URL || "http://127.0.0.1:3839").replace(/\/$/, "");

// Bat dau luong dang nhap QR: sidecar tao ma moi, modal poll /api/zalo/status
// va hien anh tu /api/zalo/qr.
export async function POST() {
  try {
    const res = await fetch(`${SIDECAR_URL}/login/qr`, {
      method: "POST",
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data.error || "Sidecar Zalo chưa chạy" },
        { status: res.status }
      );
    }
    return NextResponse.json({ success: true, ...data });
  } catch {
    return NextResponse.json(
      { error: "Không gọi được sidecar Zalo (cổng 3839) — chạy start-zalo-sidecar.bat trước" },
      { status: 503 }
    );
  }
}
