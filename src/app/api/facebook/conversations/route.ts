import { NextRequest, NextResponse } from "next/server";
import { getStoredFacebookData, syncConversationsFromMeta } from "@/lib/realConversationsStore";
import { getFbWebhookConfig, getAllConnectedPages } from "@/lib/webhookConfig";

export async function GET(req: NextRequest) {
  try {
    const config = getFbWebhookConfig();
    const connectedPages = getAllConnectedPages();
    const { searchParams } = new URL(req.url);
    const forceSync = searchParams.get("sync") === "true";

    let store = getStoredFacebookData();

    // Tự động kéo tin nhắn mới nhất nếu dữ liệu quá 45 giây hoặc có tham số sync=true
    const isStale = !store.lastSyncedAt || Date.now() - new Date(store.lastSyncedAt).getTime() > 45000;
    const canSync = (config.pageAccessToken && config.pageId) || connectedPages.length > 0;

    if (canSync && (forceSync || isStale)) {
      try {
        store = await syncConversationsFromMeta(40);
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
