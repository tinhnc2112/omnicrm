import { NextRequest, NextResponse } from "next/server";
import { metaClient } from "@/lib/metaFacebookClient";
import { saveFbWebhookConfig, addOrUpdateConnectedPage } from "@/lib/webhookConfig";

export async function POST(req: NextRequest) {
  try {
    const { pageAccessToken } = await req.json().catch(() => ({}));

    if (typeof pageAccessToken !== "string" || !pageAccessToken.trim()) {
      return NextResponse.json(
        { error: "Vui lòng nhập Page Access Token" },
        { status: 400 }
      );
    }

    const trimmedToken = pageAccessToken.trim();
    const page = await metaClient.getPageProfile(trimmedToken);

    // Lưu cấu hình Page vào Neon (Channel) — await để lỗi lưu không bị nuốt
    // và response không báo thành công trước khi ghi xong.
    await addOrUpdateConnectedPage({
      pageId: page.id,
      pageName: page.name,
      pageAccessToken: trimmedToken,
      pageAvatar: page.picture?.data?.url || "",
      connectedAt: new Date().toISOString(),
      isActive: true,
    });

    // Thử đăng ký nhận Webhook cho Page
    let webhookSubscribed = false;
    let subscribeNotice: string | null = null;
    try {
      webhookSubscribed = await metaClient.subscribePageToWebhook(page.id, trimmedToken);
    } catch (e: any) {
      subscribeNotice =
        "Token đã kết nối thành công với Fanpage! Để nhận tin nhắn webhook tự động, bạn có thể bấm nút Subscribe trang trong Meta Developer Console hoặc thêm quyền pages_manage_metadata vào token.";
    }

    return NextResponse.json({
      success: true,
      page: {
        id: page.id,
        name: page.name,
        avatar: page.picture?.data?.url || "",
      },
      webhookSubscribed,
      subscribeNotice,
    });
  } catch (error) {
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : "Lỗi kiểm tra token" }, { status: 500 });
  }
}
