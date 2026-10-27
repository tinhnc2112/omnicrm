import { NextRequest, NextResponse } from "next/server";
import { extractPhonesFromText, parseVietnameseAddress } from "@/lib/vietnameseAddressParser";
import { getFbWebhookConfig } from "@/lib/webhookConfig";
import { handleIncomingWebhookMessage } from "@/lib/realConversationsStore";

/**
 * 1. GET: Xác thực Webhook với Meta for Developers
 * Meta gửi: GET /api/webhooks/facebook?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const config = getFbWebhookConfig();
  const validTokens = [
    config.verifyToken,
    process.env.FB_WEBHOOK_VERIFY_TOKEN,
    "omnicrm_fb_webhook_2026",
  ].filter(Boolean);

  console.log("=== [META WEBHOOK VERIFY REQUEST] ===");
  console.log(`- hub.mode: ${mode}`);
  console.log(`- Token từ Meta: "${token}"`);
  console.log(`- Token hợp lệ của hệ thống:`, validTokens);

  if (mode === "subscribe" && token && validTokens.includes(token)) {
    console.log("-> XÁC THỰC WEBHOOK VỚI META THÀNH CÔNG! Trả về challenge:", challenge);
    return new Response(challenge || "", { status: 200 });
  }

  console.error("-> XÁC THỰC THẤT BẠI: Verify Token từ Meta không khớp với token đã cấu hình trên server!");
  return new Response("Forbidden: Verify Token mismatch", { status: 403 });
}

/**
 * 2. POST: Đón nhận tin nhắn theo thời gian thực từ khách hàng trên Facebook Messenger
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (body.object === "page") {
      for (const entry of body.entry) {
        const pageId = entry.id;

        if (entry.messaging && Array.isArray(entry.messaging)) {
          for (const event of entry.messaging) {
            const senderPsid = event.sender?.id;
            const messageText = event.message?.text || "";
            const messageId = event.message?.mid;
            const rawAttachments = event.message?.attachments;
            const stickerId = event.message?.sticker_id;
            const timestamp = event.timestamp || Date.now();

            const webhookAttachments: any[] = [];
            if (stickerId) {
              webhookAttachments.push({
                id: `sticker_${stickerId}`,
                type: "STICKER",
                url: `https://graph.facebook.com/${stickerId}/picture`,
              });
            }
            if (Array.isArray(rawAttachments)) {
              for (const a of rawAttachments) {
                const payloadUrl = a.payload?.url;
                if (payloadUrl) {
                  const isImg = a.type === "image" || a.type === "sticker";
                  webhookAttachments.push({
                    id: a.payload?.sticker_id || `att_${Date.now()}`,
                    type: isImg ? (a.payload?.sticker_id ? "STICKER" : "IMAGE") : (a.type?.toUpperCase() || "FILE"),
                    url: payloadUrl,
                  });
                }
              }
            }

            if ((!messageText && webhookAttachments.length === 0) || senderPsid === pageId) continue;

            console.log(`=== [TIN NHẮN REAL-TIME TỪ FACEBOOK] ===`);
            console.log(`Page ID: ${pageId}`);
            console.log(`Khách hàng (PSID): ${senderPsid}`);
            console.log(`Nội dung: ${messageText} (${webhookAttachments.length} đính kèm)`);

            // Lưu tin nhắn và khách hàng vào kho dữ liệu thật
            try {
              await handleIncomingWebhookMessage({
                pageId,
                senderPsid,
                recipientId: pageId,
                messageId,
                text: messageText,
                attachments: webhookAttachments.length > 0 ? webhookAttachments : undefined,
                timestamp,
              });
            } catch (err) {
              console.error("Lỗi lưu tin nhắn webhook:", err);
            }
          }
        }
      }

      return new Response("EVENT_RECEIVED", { status: 200 });
    }

    return new Response("Not Found", { status: 404 });
  } catch (error: any) {
    console.error("Lỗi xử lý Facebook Webhook:", error);
    return new Response("Internal Server Error", { status: 500 });
  }
}
