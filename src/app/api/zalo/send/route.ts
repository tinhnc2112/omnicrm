import { NextRequest, NextResponse } from "next/server";
import { appendOwnZaloMessage } from "@/lib/zaloStore";

const SIDECAR_URL = (process.env.ZALO_SIDECAR_URL || "http://127.0.0.1:3839").replace(/\/$/, "");

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const threadId = String(body.threadId || "");
    const text = String(body.text || "").trim();
    const threadType = body.threadType === "group" ? "group" : "user";
    if (!threadId || !text) {
      return NextResponse.json({ error: "Thiếu threadId hoặc nội dung" }, { status: 400 });
    }

    const res = await fetch(`${SIDECAR_URL}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threadId, threadType, text }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data.error || "Sidecar Zalo chưa kết nối — kiểm tra sidecar rồi gửi lại" },
        { status: res.status }
      );
    }
    // Gui that thanh cong thi luu tin cua minh xuong file ngay — neu khong,
    // poll 5s se ghi de mat tin vua gui vi file chua co no.
    const saved = await appendOwnZaloMessage(threadId, threadType, text);
    return NextResponse.json({ success: true, ...data, savedMessageId: saved.messageId });
  } catch (error: any) {
    return NextResponse.json(
      { error: "Không gọi được sidecar Zalo — sidecar có đang chạy không?" },
      { status: 503 }
    );
  }
}
