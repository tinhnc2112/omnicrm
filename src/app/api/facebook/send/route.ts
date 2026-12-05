import { NextRequest, NextResponse } from "next/server";
import { metaClient } from "@/lib/metaFacebookClient";
import { getFbWebhookConfig, getAllConnectedPages } from "@/lib/webhookConfig";
import { appendSentFacebookMessage } from "@/lib/realConversationsStore";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const config = await getFbWebhookConfig();

    // Token KHONG lay tu body nua (ai goi API cung co the gui mao danh bat ky trang nao).
    // Trang gui = trang cua hoi thoai (channelId fb_<pageId>), mac dinh la trang chinh.
    const channelId = body.channelId as string | undefined;
    const channelPage = channelId
      ? (await getAllConnectedPages()).find((p) => `fb_${p.pageId}` === channelId)
      : undefined;
    const pageAccessToken = channelPage?.pageAccessToken || config.pageAccessToken;
    const recipientPsid = body.recipientPsid;
    const text = body.text;
    const attachments = body.attachments;
    // Gui dang cap nhat don hang (Message Tag POST_PURCHASE_UPDATE): Meta cho
    // phep gui ca khi qua cua so 24h. Chi bat khi nguoi dung chon o hop thu.
    const asOrderUpdate = body.asOrderUpdate === true;

    if (!pageAccessToken || !recipientPsid || (!text && (!attachments || attachments.length === 0))) {
      return NextResponse.json(
        { error: "Vui lòng cung cấp recipientPsid và nội dung tin nhắn hoặc file đính kèm" },
        { status: 400 }
      );
    }

    let textResult = null;
    if (text && text.trim()) {
      textResult = asOrderUpdate
        ? await metaClient.sendOrderUpdateMessage(pageAccessToken, recipientPsid, text)
        : await metaClient.sendMessage(pageAccessToken, recipientPsid, text);
      // Lưu tin đã gửi vào store ngay để khung chat không bị mất tin ở lần poll sau.
      if (textResult?.message_id) {
        try {
          await appendSentFacebookMessage({
            pageId: channelPage?.pageId || config.pageId,
            pageName: channelPage?.pageName || config.pageName || "Fanpage",
            recipientPsid,
            messageId: textResult.message_id,
            text: text.trim(),
          });
        } catch (e) {
          console.error("Lỗi lưu tin đã gửi vào store:", e);
        }
      }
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
            if (attRes?.message_id) {
              try {
                await appendSentFacebookMessage({
                  pageId: channelPage?.pageId || config.pageId,
                  pageName: channelPage?.pageName || config.pageName || "Fanpage",
                  recipientPsid,
                  messageId: attRes.message_id,
                  text:
                    attType === "image"
                      ? "[Hình ảnh]"
                      : attType === "video"
                      ? "[Video]"
                      : attType === "audio"
                      ? "[File âm thanh]"
                      : "[Tệp đính kèm]",
                });
              } catch (e) {
                console.error("Lỗi lưu đính kèm đã gửi vào store:", e);
              }
            }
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
