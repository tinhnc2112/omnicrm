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
    const attachments = body.attachments;

    if (!pageAccessToken || !recipientPsid || (!text && (!attachments || attachments.length === 0))) {
      return NextResponse.json(
        { error: "Vui lòng cung cấp recipientPsid và nội dung tin nhắn hoặc file đính kèm" },
        { status: 400 }
      );
    }

    let textResult = null;
    if (text && text.trim()) {
      textResult = await metaClient.sendMessage(pageAccessToken, recipientPsid, text);
    }

    const attachmentResults: any[] = [];
    if (attachments && Array.isArray(attachments)) {
      for (const att of attachments) {
        let attUrl = att.url;
        if (attUrl.startsWith("/uploads/") && config.publicDomain) {
          attUrl = `${config.publicDomain.replace(/\/$/, "")}${attUrl}`;
        }

        let attType: "image" | "file" | "video" | "audio" = "file";
        if (att.type === "IMAGE" || att.type === "STICKER") {
          attType = "image";
        } else if (att.type === "VIDEO") {
          attType = "video";
        } else if (att.type === "AUDIO") {
          attType = "audio";
        }

        // Chỉ gửi sang Meta khi có URL hợp lệ (bắt đầu bằng http)
        if (attUrl.startsWith("http")) {
          try {
            const attRes = await metaClient.sendAttachment(pageAccessToken, recipientPsid, attType, attUrl);
            attachmentResults.push(attRes);
          } catch (e: any) {
            console.error("Lỗi gửi đính kèm lên Meta:", e.message);
          }
        }
      }
    }

    return NextResponse.json({ success: true, textResult, attachmentResults });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
