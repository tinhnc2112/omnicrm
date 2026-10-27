import { NextRequest, NextResponse } from "next/server";
import {
  setConversationReadStatus,
  markAllConversationsAsRead,
} from "@/lib/realConversationsStore";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, conversationId, isRead, unreadCount, channelId } = body;

    if (action === "MARK_ALL_READ") {
      const res = markAllConversationsAsRead(channelId);
      return NextResponse.json({
        success: true,
        count: res.count,
        message: `Đã đánh dấu đã đọc ${res.count} cuộc hội thoại`,
      });
    }

    if (!conversationId) {
      return NextResponse.json(
        { success: false, error: "Thiếu conversationId" },
        { status: 400 }
      );
    }

    const res = setConversationReadStatus(conversationId, Boolean(isRead), unreadCount);
    if (!res.success) {
      return NextResponse.json(
        { success: false, error: "Không tìm thấy cuộc trò chuyện" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      conversationId,
      isRead: Boolean(isRead),
      unreadCount: res.conversation?.unreadCount || 0,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Lỗi xử lý" },
      { status: 500 }
    );
  }
}
