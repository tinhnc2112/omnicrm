import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { handleIncomingZaloMessage } from "@/lib/zaloStore";
import { timingSafeEqualText } from "@/lib/securityUtils";

// Sidecar va app cung chay tren may anh. Khoa nam trong file ma chi 2
// ben doc duoc; tuyet doi khong gui khoa nay qua chat.
function getSidecarSecret(): string | null {
  try {
    const p = path.join(process.cwd(), "zalo-sidecar", "data", "sidecar_secret.txt");
    if (fs.existsSync(p)) return fs.readFileSync(p, "utf-8").trim();
  } catch { /* bo qua */ }
  return process.env.ZALO_SIDECAR_SECRET || null;
}

export async function POST(req: NextRequest) {
  try {
    const secret = getSidecarSecret();
    const provided = req.headers.get("x-zalo-sidecar-secret");
    if (!secret || !provided || !timingSafeEqualText(provided, secret)) {
      return NextResponse.json({ error: "Sai khoa sidecar" }, { status: 401 });
    }

    const body = await req.json();
    if (body?.type !== "message" || !body.threadId || !body.msgId) {
      return NextResponse.json({ error: "Thieu du lieu tin nhan" }, { status: 400 });
    }

    const result = await handleIncomingZaloMessage({
      msgId: String(body.msgId),
      threadId: String(body.threadId),
      threadType: body.threadType === "group" ? "group" : "user",
      isSelf: body.isSelf === true,
      senderId: String(body.senderId || ""),
      senderName: body.senderName || null,
      text: body.text || "",
      attachmentKind: body.attachmentKind || null,
      timestamp: Number(body.timestamp) || Date.now(),
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Lỗi nhận tin Zalo" },
      { status: 500 }
    );
  }
}
