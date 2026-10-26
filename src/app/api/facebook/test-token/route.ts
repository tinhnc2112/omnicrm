import { NextRequest, NextResponse } from "next/server";
import { metaClient } from "@/lib/metaFacebookClient";

export async function POST(req: NextRequest) {
  try {
    const { pageAccessToken } = await req.json();

    if (!pageAccessToken || !pageAccessToken.trim()) {
      return NextResponse.json(
        { error: "Vui lòng nhập Page Access Token" },
        { status: 400 }
      );
    }

    const page = await metaClient.getPageProfile(pageAccessToken.trim());

    // Thử đăng ký nhận Webhook cho Page luôn
    let webhookSubscribed = false;
    try {
      webhookSubscribed = await metaClient.subscribePageToWebhook(page.id, pageAccessToken.trim());
    } catch (e) {
      console.warn("Chưa thể tự động đăng ký Webhook (cần cấu hình Meta App Webhook):", e);
    }

    return NextResponse.json({
      success: true,
      page: {
        id: page.id,
        name: page.name,
        avatar: page.picture?.data?.url || "",
      },
      webhookSubscribed,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
