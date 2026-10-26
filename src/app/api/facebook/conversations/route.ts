import { NextRequest, NextResponse } from "next/server";
import { getStoredFacebookData, syncConversationsFromMeta } from "@/lib/realConversationsStore";
import { getFbWebhookConfig, getAllConnectedPages } from "@/lib/webhookConfig";

export async function GET(req: NextRequest) {
  try {
    const config = getFbWebhookConfig();
    const store = getStoredFacebookData();
    const connectedPages = getAllConnectedPages();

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

    const updatedStore = await syncConversationsFromMeta();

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
