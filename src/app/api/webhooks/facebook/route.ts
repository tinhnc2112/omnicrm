import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { extractPhonesFromText, parseVietnameseAddress } from "@/lib/vietnameseAddressParser";
import { getFbWebhookConfig } from "@/lib/webhookConfig";
import {
  appendSentFacebookMessage,
  handleIncomingWebhookMessage,
  markConversationRead,
} from "@/lib/realConversationsStore";

/**
 * 1. GET: Xác thực Webhook với Meta for Developers
 * Meta gửi: GET /api/webhooks/facebook?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const config = await getFbWebhookConfig();
  // Chỉ chấp nhận token đã cấu hình hoặc qua biến môi trường.
  const validTokens = [config.verifyToken, process.env.FB_WEBHOOK_VERIFY_TOKEN].filter(Boolean);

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
    const rawBody = await req.text();
    const signature = req.headers.get("x-hub-signature-256");
    const config = await getFbWebhookConfig();
    const appSecret = process.env.FACEBOOK_APP_SECRET || (config as any).appSecret;

    // Xác thực chữ ký HMAC-SHA256 từ Meta để chống giả mạo tin nhắn
    if (appSecret) {
      if (!signature) {
        console.error("-> WEBHOOK BỊ TỪ CHỐI: Thiếu header x-hub-signature-256");
        return new Response("Forbidden: Missing signature", { status: 403 });
      }

      const expectedSignature = `sha256=${crypto
        .createHmac("sha256", appSecret)
        .update(rawBody)
        .digest("hex")}`;

      const sigBuffer = Buffer.from(signature);
      const expectedBuffer = Buffer.from(expectedSignature);

      if (
        sigBuffer.length !== expectedBuffer.length ||
        !crypto.timingSafeEqual(sigBuffer, expectedBuffer)
      ) {
        console.error("-> WEBHOOK BỊ TỪ CHỐI: Chữ ký x-hub-signature-256 không hợp lệ!");
        return new Response("Forbidden: Invalid signature", { status: 403 });
      }
    } else {
      console.warn(
        "-> [CẢNH BÁO BẢO MẬT]: Chưa thiết lập FACEBOOK_APP_SECRET trong biến môi trường. Webhook đang chạy ở chế độ tương thích."
      );
    }

    const body = JSON.parse(rawBody);

    if (body.object === "page") {
      const knownPageIds = new Set([
        ...(config.connectedPages || []).map((p) => p.pageId),
        config.pageId || "",
      ]);
      for (const entry of body.entry) {
        const pageId = entry.id;
        // Bo qua su kien cua trang chua ket noi: tranh tin nhan gia mao
        // chen vao kho chi bang mot POST tu tao (webhook POST chua ky HMAC).
        if (!knownPageIds.has(pageId)) continue;

        if (entry.messaging && Array.isArray(entry.messaging)) {
          for (const event of entry.messaging) {
            const senderPsid = event.sender?.id;
            // Khach da doc tin Trang gui: chi cap nhat watermark, khong
            // tao tin nhan. Truoc day route truc tiep bo qua event nay vi
            // khong co message.text, nen dau Da xem khong bao gio hien
            // khi Worker forward thang ve app.
            if (event.read?.watermark && senderPsid && senderPsid !== pageId) {
              await markConversationRead({
                pageId,
                readerPsid: senderPsid,
                watermark: Number(event.read.watermark) || 0,
              }).catch((err) => console.error("Lỗi cập nhật đã xem:", err));
              continue;
            }
            const messageText = event.message?.text || "";
            const messageId = event.message?.mid;
            const rawAttachments = event.message?.attachments;
            const stickerId = event.message?.sticker_id;
            const timestamp = event.timestamp || Date.now();

            const webhookAttachments: any[] = [];
            // Text that cua tin template (vd thong bao dang button template):
            // webhook tra message.text rong, text that nam trong payload.text.
            let templateText = "";
            if (stickerId) {
              webhookAttachments.push({
                id: `sticker_${stickerId}`,
                type: "STICKER",
                url: `https://graph.facebook.com/${stickerId}/picture`,
              });
            }
            if (Array.isArray(rawAttachments)) {
              for (const a of rawAttachments) {
                if (a.type === "template" && typeof a.payload?.text === "string" && a.payload.text.trim()) {
                  templateText = templateText ? `${templateText}\n${a.payload.text.trim()}` : a.payload.text.trim();
                  continue;
                }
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

            const effectiveText = messageText || templateText;
            if (event.message?.is_echo && senderPsid === pageId) {
              const recipientPsid = event.recipient?.id;
              if (recipientPsid && messageId) {
                const page = (config.connectedPages || []).find(
                  (p: any) => p.pageId === pageId
                );
                await appendSentFacebookMessage({
                  pageId,
                  pageName: page?.pageName || config.pageName || "Fanpage Facebook",
                  recipientPsid,
                  messageId,
                  text: effectiveText || "[Tệp đính kèm]",
                  attachments:
                    webhookAttachments.length > 0 ? webhookAttachments : undefined,
                  timestamp,
                }).catch((err) => console.error("Lỗi lưu tin echo:", err));
              }
              continue;
            }
            if ((!effectiveText && webhookAttachments.length === 0) || senderPsid === pageId) continue;

            console.log(`=== [TIN NHẮN REAL-TIME TỪ FACEBOOK] ===`);
            console.log(`Page ID: ${pageId}`);
            console.log(`Khách hàng (PSID): ${senderPsid}`);
            console.log(`Nội dung: ${effectiveText} (${webhookAttachments.length} đính kèm)`);

            // Lưu tin nhắn và khách hàng vào kho dữ liệu thật
            try {
              await handleIncomingWebhookMessage({
                pageId,
                senderPsid,
                recipientId: pageId,
                messageId,
                text: effectiveText,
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
