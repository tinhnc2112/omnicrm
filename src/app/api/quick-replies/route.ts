import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { QuickReply } from "@/types";

const DATA_FILE = path.join(process.cwd(), "data", "quick_replies.json");

function getQuickReplies(): QuickReply[] {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const content = fs.readFileSync(DATA_FILE, "utf-8");
      return JSON.parse(content);
    }
  } catch (e) {
    console.error("Lỗi đọc quick_replies.json:", e);
  }
  return [];
}

function saveQuickReplies(data: QuickReply[]) {
  try {
    const dir = path.dirname(DATA_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (e) {
    console.error("Lỗi ghi quick_replies.json:", e);
  }
}

export async function GET() {
  const data = getQuickReplies();
  return NextResponse.json({ success: true, data });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, reply, id, replies } = body;

    let current = getQuickReplies();

    if (action === "SAVE_ALL" && Array.isArray(replies)) {
      saveQuickReplies(replies);
      return NextResponse.json({ success: true, data: replies });
    }

    if (action === "DELETE" && id) {
      current = current.filter((r) => r.id !== id);
      saveQuickReplies(current);
      return NextResponse.json({ success: true, data: current });
    }

    if (action === "ADD" && reply) {
      const newReply: QuickReply = {
        id: reply.id || `qr-${Date.now()}`,
        shortcut: reply.shortcut.trim().toLowerCase().replace(/^\//, ""),
        content: reply.content.trim(),
        topic: reply.topic?.trim() || "Chung",
      };
      current.push(newReply);
      saveQuickReplies(current);
      return NextResponse.json({ success: true, data: current });
    }

    if (action === "UPDATE" && reply) {
      current = current.map((r) =>
        r.id === reply.id
          ? {
              ...r,
              shortcut: reply.shortcut.trim().toLowerCase().replace(/^\//, ""),
              content: reply.content.trim(),
              topic: reply.topic?.trim() || r.topic,
            }
          : r
      );
      saveQuickReplies(current);
      return NextResponse.json({ success: true, data: current });
    }

    return NextResponse.json({ success: false, error: "Hành động không hợp lệ" }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
