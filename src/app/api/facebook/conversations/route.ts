import { NextRequest, NextResponse } from "next/server";
import {
  getStoredFacebookData,
  syncConversationsFromMeta,
  fastSyncLatestConversations,
} from "@/lib/realConversationsStore";
import { getFbWebhookConfig, getAllConnectedPages } from "@/lib/webhookConfig";

export async function GET(req: NextRequest) {
  try {
    const config = getFbWebhookConfig();
    const connectedPages = getAllConnectedPages();
    const { searchParams } = new URL(req.url);
    const forceSync = searchParams.get("sync") === "true";
    const isAutoPoll = searchParams.get("poll") === "true";

    let store = getStoredFacebookData();

    // Tự động kiểm tra tin nhắn mới: Nếu cách lần quét trước > 5 giây hoặc poll=true hoặc sync=true
    const isStale = !store.lastSyncedAt || Date.now() - new Date(store.lastSyncedAt).getTime() > 5000;
    const canSync = (config.pageAccessToken && config.pageId) || connectedPages.length > 0;

    if (canSync && (forceSync || isAutoPoll || isStale)) {
      try {
        // Quét siêu tốc 5 cuộc trò chuyện mới nhất của tất cả Fanpage trong ~1 giây (chạy song song)
        store = await fastSyncLatestConversations(5);
      } catch (syncErr) {
        console.warn("Background fast sync failed, using cached store:", syncErr);
      }
    }

    return NextResponse.json({
      success: true,
      hasToken: Boolean((config.pageAccessToken && config.pageId) || connectedPages.length > 0),
      pageInfo: config.pageId
        ? {
            id: config.pageId,
            name: config.pageName,
            avatar: config.pageAvatar,
          }
        : null,
      connectedPages,
      data: store,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const config = getFbWebhookConfig();

    if (!config.pageAccessToken || !config.pageId) {
      return NextResponse.json(
        {
          success: false,
          error: "Chưa cấu hình Page Access Token hoặc Page ID. Vui lòng vào Cài đặt để kết nối Fanpage trước.",
        },
        { status: 400 }
      );
    }

    const { searchParams } = new URL(req.url);
    const limit = Number(searchParams.get("limit")) || 60;
    const updatedStore = await syncConversationsFromMeta(limit);

    return NextResponse.json({
      success: true,
      count: updatedStore.conversations.length,
      data: updatedStore,
      pageName: config.pageName,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Không thể đồng bộ từ Facebook" },
      { status: 500 }
    );
  }
}
