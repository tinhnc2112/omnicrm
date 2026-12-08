import { NextRequest, NextResponse } from "next/server";
import {
  setConversationReadStatus,
  markAllConversationsAsRead,
} from "@/lib/realConversationsStore";
import { isValidEntityId } from "@/lib/securityUtils";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { action, conversationId, isRead, unreadCount, channelId } = body ?? {};

    if (action === "MARK_ALL_READ") {
      if (channelId !== undefined && channelId !== "ALL" && !isValidEntityId(channelId)) {
        return NextResponse.json({ success: false, error: "channelId không hợp lệ" }, { status: 400 });
      }
      const res = await markAllConversationsAsRead(channelId);
      return NextResponse.json({
        success: true,
        count: res.count,
        message: `Đã đánh dấu đã đọc ${res.count} cuộc hội thoại`,
      });
    }

    if (!isValidEntityId(conversationId)) {
      return NextResponse.json(
        { success: false, error: "Thiếu hoặc sai conversationId" },
        { status: 400 }
      );
    }
    const safeUnread =
      typeof unreadCount === "number" && Number.isFinite(unreadCount)
        ? Math.min(9999, Math.max(0, Math.floor(unreadCount)))
        : 1;
    const res = await setConversationReadStatus(conversationId, Boolean(isRead), safeUnread);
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
      unreadCount: res.conversation?.unreadCount ?? 0,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "Lỗi xử lý" },
      { status: 500 }
    );
  }
}
