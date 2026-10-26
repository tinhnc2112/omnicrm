import { NextRequest, NextResponse } from "next/server";
import { metaClient } from "@/lib/metaFacebookClient";
import { getFbWebhookConfig } from "@/lib/webhookConfig";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const config = getFbWebhookConfig();

    const pageAccessToken = body.pageAccessToken || config.pageAccessToken;
    const recipientPsid = body.recipientPsid;
    const text = body.text;

    if (!pageAccessToken || !recipientPsid || !text) {
      return NextResponse.json(
        { error: "Vui lòng cấu hình Page Access Token trước và cung cấp recipientPsid, nội dung tin nhắn" },
        { status: 400 }
      );
    }

    const result = await metaClient.sendMessage(pageAccessToken, recipientPsid, text);
    return NextResponse.json({ success: true, data: result });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
