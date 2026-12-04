import { NextResponse } from "next/server";

const SIDECAR_URL = (process.env.ZALO_SIDECAR_URL || "http://127.0.0.1:3839").replace(/\/$/, "");

export async function GET() {
  try {
    const res = await fetch(`${SIDECAR_URL}/status`, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json({ sidecarUp: res.ok, ...data });
  } catch {
    return NextResponse.json({
      sidecarUp: false,
      status: "offline",
      lastError: "Không gọi được sidecar Zalo (cổng 3839) — sidecar có đang chạy không?",
    });
  }
}
