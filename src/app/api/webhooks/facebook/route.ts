import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { extractPhonesFromText, parseVietnameseAddress } from "@/lib/vietnameseAddressParser";
import { getFbWebhookConfig } from "@/lib/webhookConfig";
import {
  appendSentFacebookMessage,
  handleIncomingWebhookMessage,
  markConversationRead,
  ingestFeedCommentEvents,
  recordWebhookIngestError,
} from "@/lib/realConversationsStore";
import { extractReplyToMid, extractReplyToText } from "@/lib/messageReplyLogic";
import {
  attachmentPlaceholder,
  webhookAttachmentToMessageAttachment,
} from "@/lib/messageAttachments";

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
    if (rawBody.length > 1024 * 1024) {
      return new Response("Payload Too Large", { status: 413 });
    }
    const signature = req.headers.get("x-hub-signature-256");
    const config = await getFbWebhookConfig();
    const appSecret = process.env.FACEBOOK_APP_SECRET || (config as any).appSecret;
    // Worker Cloudflare đã kiểm HMAC Meta bằng APP_SECRET của Worker rồi
    // mới forward kèm pull secret dùng chung. Chấp nhận đường này để
    // realtime không bị khóa khi app chưa nhập App Secret; request trực
    // tiếp từ internet không có pull secret vẫn phải qua HMAC bên dưới.
    const workerPullSecret = req.headers.get("x-pull-secret") || "";
    const expectedPullSecret = config.fbWorkerPullSecret || "";
    const workerAuthenticated =
      expectedPullSecret.length > 0 &&
      workerPullSecret.length === expectedPullSecret.length &&
      crypto.timingSafeEqual(Buffer.from(workerPullSecret), Buffer.from(expectedPullSecret));

    // Xác thực chữ ký HMAC-SHA256 từ Meta để chống giả mạo tin nhắn.
    // Fail-closed: thiếu App Secret và không phải Worker đã xác thực
    // thì từ chối, không xử lý payload.
    if (!appSecret && !workerAuthenticated) {
      console.error("-> WEBHOOK BỊ TỪ CHỐI: Chưa cấu hình FACEBOOK_APP_SECRET");
      return new Response("Forbidden: Webhook secret not configured", { status: 403 });
    }
    if (appSecret && !workerAuthenticated) {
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
    }

    const body = JSON.parse(rawBody);

    if (body.object === "page") {
      const knownPageIds = new Set([
        ...(config.connectedPages || []).map((p) => p.pageId),
        config.pageId || "",
      ]);
      if (!Array.isArray(body.entry) || body.entry.length > 100) {
        return new Response("Bad Request", { status: 400 });
      }
      const failures: Array<{ pageId: string; kind: string; messageId?: string; error: string }> = [];
      for (const entry of body.entry) {
        const pageId = entry.id;
        // Bo qua su kien cua trang chua ket noi: tranh tin nhan gia mao
        // chen vao kho chi bang mot POST tu tao (webhook POST chua ky HMAC).
        if (!knownPageIds.has(pageId)) continue;

        // Feed comment: ingest exactly this pushed post/comment with
        // the Page token. This works for ads run by another account;
        // it is not a background/global sync. Failures keep a retry
        // marker for the owner's manual Đồng bộ.
        if (Array.isArray(entry.changes) && entry.changes.length > 0) {
          try {
            const commentResult = await ingestFeedCommentEvents([entry]);
            for (const err of commentResult.errors) {
              failures.push({ pageId, kind: "feed-comment", error: err });
            }
          } catch (err: any) {
            failures.push({ pageId, kind: "feed-comment", error: String(err?.message || err) });
          }
        }

        // Tin den khi ung dung khac (Meta Business Agent) dang giu doan
        // chat duoc Meta day o entry.standby, khong phai entry.messaging.
        // Xu ly standby giong messaging de hop thu thay du tin khach;
        // ingest chong trung theo messageId nen khong trung tin.
        const messagingEvents = [
          ...(Array.isArray(entry.messaging) ? entry.messaging : []),
          ...(Array.isArray(entry.standby) ? entry.standby : []),
        ];
        if (messagingEvents.length > 0) {
          for (const event of messagingEvents.slice(0, 100)) {
            const senderPsid = event.sender?.id;
            // Khach da doc tin Trang gui: chi cap nhat watermark, khong
            // tao tin nhan. Truoc day route truc tiep bo qua event nay vi
            // khong co message.text, nen dau Da xem khong bao gio hien
            // khi Worker forward thang ve app.
            if (event.read?.watermark && senderPsid && senderPsid !== pageId) {
              try {
                await markConversationRead({
                  pageId,
                  readerPsid: senderPsid,
                  watermark: Number(event.read.watermark) || 0,
                });
              } catch (err: any) {
                failures.push({ pageId, kind: "read", error: String(err?.message || err) });
              }
              continue;
            }
            const messageText = event.message?.text || "";
            const messageId = event.message?.mid;
            const rawAttachments = event.message?.attachments;
            const stickerId = event.message?.sticker_id;
            const replyToMid = extractReplyToMid(event.message?.reply_to);
            const replyTo = replyToMid
              ? {
                  externalMsgId: replyToMid,
                  content: extractReplyToText(event.message?.reply_to),
                }
              : undefined;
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
                const normalized = webhookAttachmentToMessageAttachment(
                  a,
                  `att_${messageId || Date.now()}_${webhookAttachments.length}`
                );
                if (normalized) webhookAttachments.push(normalized);
              }
            }

            const effectiveText = messageText || templateText;
            if (event.message?.is_echo && senderPsid === pageId) {
              const recipientPsid = event.recipient?.id;
              if (recipientPsid && messageId) {
                const page = (config.connectedPages || []).find(
                  (p: any) => p.pageId === pageId
                );
                try {
                  await appendSentFacebookMessage({
                  pageId,
                  pageName: page?.pageName || (config.pageId === pageId ? config.pageName : undefined) || "Fanpage Facebook",
                  recipientPsid,
                  messageId,
                  text:
                    effectiveText ||
                    (webhookAttachments.length > 0
                      ? attachmentPlaceholder(webhookAttachments[0])
                      : "[Tệp đính kèm]"),
                  attachments:
                    webhookAttachments.length > 0 ? webhookAttachments : undefined,
                    timestamp,
                    replyTo,
                  });
                } catch (err: any) {
                  failures.push({ pageId, kind: "echo", messageId, error: String(err?.message || err) });
                }
              } else if (event.message) {
                failures.push({ pageId, kind: "echo", messageId, error: "echo thieu recipient/messageId" });
              }
              continue;
            }
            if (senderPsid === pageId) continue;
            if (!senderPsid || !messageId) {
              if (event.message) {
                failures.push({ pageId, kind: "message", messageId, error: "tin thieu sender/messageId" });
              }
              continue;
            }
            if (!effectiveText && webhookAttachments.length === 0) continue;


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
                replyTo,
              });
            } catch (err: any) {
              failures.push({ pageId, kind: "message", messageId, error: String(err?.message || err) });
            }
          }
        }
      }

      if (failures.length > 0) {
        // Khong fake EVENT_RECEIVED: ghi loi ben vung + tra 500 de
        // Meta/Worker thu lai. Xu ly lai an toan nho dedupe theo
        // message/comment id va marker binh luan pending.
        for (const failure of failures.slice(0, 10)) {
          console.error("Lỗi ingest webhook:", failure.kind, failure.error);
          await recordWebhookIngestError(failure).catch(() => {});
        }
        return new Response("Webhook ingest incomplete", { status: 500 });
      }
      return new Response("EVENT_RECEIVED", { status: 200 });
    }

    return new Response("Not Found", { status: 404 });
  } catch (error: any) {
    console.error("Lỗi xử lý Facebook Webhook:", error);
    return new Response("Internal Server Error", { status: 500 });
  }
}
