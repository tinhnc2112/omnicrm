import { NextRequest, NextResponse } from "next/server";
import { metaClient, isMetaUncertainOutcome } from "@/lib/metaFacebookClient";
import { sanitizeMetaError } from "@/lib/facebookAdsLogic.js";
import { getFbWebhookConfig } from "@/lib/webhookConfig";
import { RequestTiming } from "@/lib/timing";
import {
  invalidateThreadControl,
  markThreadControlOwned,
  sendWithThreadControlFallback,
} from "@/lib/threadControlCache";
import { isHttpsOrLocalhostUrl } from "@/lib/securityUtils";
import { appendSentFacebookMessage } from "@/lib/realConversationsStore";
import { getPrisma } from "@/lib/prisma";
import { replySnapshotFromMessage, type MessageReplySnapshot } from "@/lib/messageReplyLogic";
import { SESSION_COOKIE, verifySession } from "@/lib/authToken";
import { decideMessengerSend } from "@/lib/humanAgentLogic";

function metaSendErrorResponse(error: any, sendMode?: "RESPONSE" | "HUMAN_AGENT") {
  const metaCode = error?.metaCode;
  const metaSubcode = error?.metaSubcode;
  console.error("Gửi tin Facebook thất bại:", {
    metaCode,
    metaSubcode,
    uncertain: Boolean(error?.uncertain),
    message: sanitizeMetaError(error),
  });
  if (isMetaUncertainOutcome(error)) {
    return NextResponse.json(
      {
        success: false,
        uncertain: true,
        code: "META_OUTCOME_UNKNOWN",
        error:
          sanitizeMetaError(error) ||
          "Chưa rõ Meta đã gửi tin hay chưa. Kiểm tra lại đoạn chat trước khi gửi lại để tránh trùng.",
      },
      { status: 502 }
    );
  }
  if (metaCode === 27 || metaCode === 2018464 || metaSubcode === 2018464) {
    return NextResponse.json({ success:false, code:"THREAD_CONTROL_NOT_DEFAULT_APP", metaCode, metaSubcode,
      error:"Không gửi được vì Conversation Routing chưa bật hoặc OmniCRM chưa phải ứng dụng mặc định của Trang. Vào Cài đặt Trang → Tin nhắn nâng cao (Conversation Routing) → chọn Omni CRM làm ứng dụng mặc định, rồi gửi lại. Khi đó AI Meta có thể không còn tự giữ/trả lời các đoạn chat mới." }, { status:409 });
  }
  if (metaSubcode === 2018300) {
    return NextResponse.json({ success:false, code:"THREAD_CONTROLLED_BY_ANOTHER_APP", metaCode, metaSubcode,
      error:"Không gửi được vì một ứng dụng khác đang kiểm soát đoạn chat này. Vào Cài đặt Trang → Tin nhắn nâng cao (Conversation Routing) → chọn Omni CRM làm ứng dụng mặc định, rồi gửi lại. Khi đó AI Meta có thể không còn tự giữ/trả lời các đoạn chat mới." }, { status:409 });
  }
  if (sendMode === "HUMAN_AGENT" && [10, 100, 200, 230].includes(metaCode)) {
    return NextResponse.json({ success:false, code:"HUMAN_AGENT_NOT_APPROVED", metaCode, metaSubcode,
      error:"Meta chưa cho OmniCRM gửi dạng Human Agent. App cần được duyệt quyền human_agent và hoàn tất Business Verification; trước khi được duyệt, tin quá 24 giờ vẫn bị Meta chặn." }, { status:403 });
  }
  if (metaCode === 10 && [2018278, 2534022, 2018065].includes(metaSubcode)) {
    return NextResponse.json({ success:false, code:"OUTSIDE_24H_WINDOW", metaCode, metaSubcode,
      error:"Không gửi được tin thường vì khách chưa nhắn lại trong 24 giờ gần nhất. Trong vòng 7 ngày, nhân viên có thể tự soạn/gửi tay dạng Human Agent nếu app đã được Meta duyệt quyền human_agent; quá 7 ngày phải chờ khách nhắn lại hoặc dùng mẫu Utility đã duyệt." }, { status:422 });
  }
  if (metaCode === 200 || metaCode === 230) {
    return NextResponse.json({ success:false, code:"PAGES_MESSAGING_NOT_LIVE", metaCode, metaSubcode,
      error:"Meta chưa cho OmniCRM gửi tin cho khách thường vì quyền pages_messaging chưa được duyệt và/hoặc ứng dụng chưa chuyển Live. Hiện chỉ tài khoản có vai trò trong ứng dụng mới nhận được tin thử." }, { status:403 });
  }
  if (metaCode === 190) {
    return NextResponse.json({ success:false, code:"PAGE_TOKEN_INVALID", metaCode, metaSubcode,
      error:"Token của Trang đã hết hạn hoặc bị thu hồi. Cần đổi lại Page Access Token trong Cài đặt OmniCRM." }, { status:403 });
  }
  return NextResponse.json({ success:false, code:"META_SEND_FAILED", metaCode, metaSubcode,
    error: sanitizeMetaError(error) || "Meta từ chối gửi tin nhắn." }, { status:502 });
}

export async function POST(req: NextRequest) {
  const timing = new RequestTiming();
  let sendMode: "RESPONSE" | "HUMAN_AGENT" | undefined;
  try {
    // Middleware đã chặn chưa đăng nhập; kiểm tra lại tại route để
    // Human Agent chỉ gắn với hành động của nhân viên có phiên thật,
    // không phải job tự động/AI gọi nội bộ.
    const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
    if (!session) {
      return NextResponse.json(
        { success: false, code: "STAFF_SESSION_REQUIRED", error: "Cần đăng nhập nhân viên để gửi tin." },
        { status: 401 }
      );
    }
    const body = await req.json().catch(() => ({}));
    // Cached config (5s TTL, invalidated on write): no Neon round-trip
    // on the hot path in the common case, and the channel list comes
    // from the same load instead of a second query.
    const config = await getFbWebhookConfig();
    timing.mark("config");

    const channelId = typeof body.channelId === "string" ? body.channelId : undefined;
    const channelPage = channelId
      ? (config.connectedPages || []).find((p) => `fb_${p.pageId}` === channelId)
      : undefined;
    if (channelId && !channelPage) {
      return NextResponse.json({ success:false, code:"CHANNEL_NOT_FOUND", error:"Không tìm thấy Trang của hội thoại này trong OmniCRM." }, { status:400 });
    }
    const pageAccessToken = channelPage?.pageAccessToken || config.pageAccessToken;
    const recipientPsid = typeof body.recipientPsid === "string" ? body.recipientPsid : "";
    const text = typeof body.text === "string" ? body.text : "";
    const attachments = Array.isArray(body.attachments) ? body.attachments : [];
    const asHumanAgent = body.asHumanAgent === true;
    const manualHumanReply = body.manualHumanReply === true;
    const conversationId = typeof body.conversationId === "string" ? body.conversationId : "";
    const replyToMessageId =
      typeof body.replyToMessageId === "string" ? body.replyToMessageId.trim() : "";

    if (!pageAccessToken || !recipientPsid || (!text.trim() && attachments.length === 0)) {
      return NextResponse.json(
        { error: "Vui lòng cung cấp recipientPsid và nội dung tin nhắn hoặc file đính kèm" },
        { status: 400 }
      );
    }

    const pageId = channelPage?.pageId || config.pageId || "";

    if (body.asOrderUpdate === true) {
      return NextResponse.json(
        {
          success: false,
          code: "RETIRED_MESSAGE_TAG",
          error:
            "Thẻ cập nhật đơn hàng POST_PURCHASE_UPDATE đã bị Meta ngừng từ 27/04/2026 nên OmniCRM không gửi bằng thẻ này nữa. Cập nhật đơn ngoài 24 giờ dùng mẫu Utility đã duyệt; trả lời tay trong 7 ngày dùng Human Agent.",
        },
        { status: 422 }
      );
    }
    if (!conversationId || !pageId) {
      return NextResponse.json(
        { success: false, code: "CONVERSATION_REQUIRED", error: "Thiếu hội thoại/Trang của tin cần gửi nên chưa gửi." },
        { status: 400 }
      );
    }

    // Server tự kiểm tra hội thoại thuộc đúng Trang, đúng khách nhận và
    // mốc tin cuối của khách. Client không được tự khai cửa sổ 24h/7
    // ngày hay chỉ định mid trích dẫn tùy ý.
    const prisma = getPrisma();
    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { channel: true, customer: true },
    });
    const recipientMatches =
      conversation?.customer?.fbUserPsid === recipientPsid ||
      conversationId === `fb_conv_${pageId}_${recipientPsid}` ||
      conversationId === `fb_conv_${recipientPsid}`;
    if (
      !conversation ||
      conversation.channel?.externalId !== pageId ||
      !recipientMatches
    ) {
      return NextResponse.json(
        { success: false, code: "CONVERSATION_TARGET_INVALID", error: "Hội thoại không thuộc đúng Trang/khách này nên chưa gửi." },
        { status: 400 }
      );
    }
    const latestCustomerMessage = await prisma.message.findFirst({
      where: { conversationId, senderType: "CUSTOMER" },
      orderBy: [{ createdAt: "desc" }, { seq: "desc" }],
      select: { createdAt: true },
    });
    const decision = decideMessengerSend({
      lastCustomerAt: latestCustomerMessage?.createdAt,
      requestedHumanAgent: asHumanAgent,
      manualHumanReply,
    });
    if (!decision.allowed) {
      return NextResponse.json(
        { success: false, code: decision.code, error: decision.error },
        { status: 422 }
      );
    }
    sendMode = decision.mode;

    let replyTo: MessageReplySnapshot | undefined;
    if (replyToMessageId) {
      const quoted = await prisma.message.findFirst({
        where: {
          id: replyToMessageId,
          conversationId,
          senderType: "CUSTOMER",
          externalMsgId: { not: null },
        },
        select: {
          id: true,
          externalMsgId: true,
          content: true,
          senderName: true,
          attachments: true,
        },
      });
      const snapshot = quoted
        ? replySnapshotFromMessage({
            ...quoted,
            attachments: Array.isArray(quoted.attachments)
              ? (quoted.attachments as Array<{ type?: string }>)
              : undefined,
          })
        : null;
      if (!snapshot) {
        return NextResponse.json(
          { success: false, code: "REPLY_TARGET_INVALID", error: "Không tìm thấy tin khách cần trích dẫn trong hội thoại này nên chưa gửi." },
          { status: 400 }
        );
      }
      replyTo = snapshot;
    }

    // Send directly first. Calling take_thread_control up front breaks
    // every send when Conversation Routing is off (#27/2018464), even if
    // no other app holds the thread. Only an explicit thread-control
    // rejection from the send triggers one take + one retry.
    const sendWithThreadRetry = async <T,>(fn: () => Promise<T>): Promise<T> => {
      if (!pageId) return fn();
      return sendWithThreadControlFallback({
        send: fn,
        takeThreadControl: () =>
          metaClient.takeThreadControl(pageId, pageAccessToken, recipientPsid),
        markOwned: () => markThreadControlOwned(pageId, recipientPsid),
        invalidate: () => invalidateThreadControl(pageId, recipientPsid),
        onTakeError: (takeErr) => {
          const metaCode = (takeErr as { metaCode?: number })?.metaCode;
          const metaSubcode = (takeErr as { metaSubcode?: number })?.metaSubcode;
          console.error("Không lấy lại được quyền điều khiển đoạn chat:", {
            metaCode,
            metaSubcode,
          });
        },
      });
    };

    const persistSent = async (
      messageId: string,
      label: string,
      replySnapshot?: MessageReplySnapshot
    ) => {
      try {
        await appendSentFacebookMessage({
          pageId,
          pageName: channelPage?.pageName || config.pageName || "Fanpage",
          recipientPsid,
          messageId,
          text: label,
          replyTo: replySnapshot,
        });
      } catch (e) {
        console.error("Lỗi lưu tin đã gửi vào store:", e instanceof Error ? e.message : e);
      }
    };

    let textResult: { message_id?: string } | null = null;
    if (text.trim()) {
      textResult = await sendWithThreadRetry(() =>
        sendMode === "HUMAN_AGENT"
          ? metaClient.sendHumanAgentMessage(pageAccessToken, recipientPsid, text, replyTo?.externalMsgId)
          : metaClient.sendMessage(pageAccessToken, recipientPsid, text, replyTo?.externalMsgId)
      );
      timing.mark("graph");
      if (textResult?.message_id) {
        await persistSent(textResult.message_id, text.trim(), replyTo);
        timing.mark("db");
      }
    }

    const attachmentResults: unknown[] = [];
    const failedAttachmentIndexes: number[] = [];
    const uncertainAttachmentIndexes: number[] = [];
    let firstAttachmentError: unknown = null;
    for (let index = 0; index < attachments.length; index++) {
      const att = attachments[index];
      let attUrl = typeof att?.url === "string" ? att.url : "";
      // New Neon uploads (/api/upload/<id>?token=...) and legacy
      // /uploads/ both become absolute via publicDomain for Meta fetch.
      if ((attUrl.startsWith("/api/upload/") || attUrl.startsWith("/uploads/")) && config.publicDomain) {
        const base = config.publicDomain.replace(/\/$/, "");
        if (isHttpsOrLocalhostUrl(base)) attUrl = `${base}${attUrl}`;
      }
      let attType: "image" | "file" | "video" | "audio" = "file";
      if (att?.type === "IMAGE" || att?.type === "STICKER") attType = "image";
      else if (att?.type === "VIDEO") attType = "video";
      else if (att?.type === "AUDIO") attType = "audio";

      if (!attUrl.startsWith("http")) {
        // Invalid attachment URL is a definite per-file failure, never
        // silently skipped.
        failedAttachmentIndexes.push(index);
        if (!firstAttachmentError) {
          firstAttachmentError = new Error("Tệp đính kèm không có đường dẫn hợp lệ để gửi.");
        }
        continue;
      }
      try {
        const attRes = await sendWithThreadRetry(() =>
          metaClient.sendAttachment(
            pageAccessToken,
            recipientPsid,
            attType,
            attUrl,
            !text.trim() && index === 0 ? replyTo?.externalMsgId : undefined,
            { humanAgent: sendMode === "HUMAN_AGENT" }
          )
        );
        attachmentResults.push(attRes);
        if (attRes?.message_id) {
          await persistSent(
            attRes.message_id,
            attType === "image" ? "[Hình ảnh]" : attType === "video" ? "[Video]" : attType === "audio" ? "[Tin nhắn thoại]" : "[Tệp đính kèm]",
            !text.trim() && index === 0 ? replyTo : undefined
          );
        }
      } catch (e) {
        failedAttachmentIndexes.push(index);
        if (isMetaUncertainOutcome(e)) uncertainAttachmentIndexes.push(index);
        if (!firstAttachmentError) firstAttachmentError = e;
        const err = e as { metaCode?: number; metaSubcode?: number; uncertain?: boolean };
        console.error("Lỗi gửi đính kèm lên Meta:", {
          index,
          metaCode: err?.metaCode,
          metaSubcode: err?.metaSubcode,
          uncertain: Boolean(err?.uncertain),
        });
      }
    }
    timing.mark("attachments");
    timing.log("facebook-send");
    const failedAttachments = failedAttachmentIndexes.map((i) => attachments[i]);
    const somethingSent = Boolean(textResult?.message_id) || attachmentResults.length > 0;
    if (failedAttachmentIndexes.length > 0 && !somethingSent) {
      // Nothing was confirmed sent: surface the first error as a
      // definite/uncertain failure instead of a fake partial success.
      throw firstAttachmentError || new Error("Không gửi được tệp đính kèm qua Meta.");
    }
    if (failedAttachmentIndexes.length > 0) {
      // Partial success contract (client useCrmStore already handles
      // it): HTTP 207, success=true, partial=true, and exactly which
      // attachments failed so retry sends only those files.
      const res = NextResponse.json(
        {
          success: true,
          partial: true,
          textResult,
          attachmentResults,
          failedAttachments,
          failedAttachmentIndexes,
          ...(uncertainAttachmentIndexes.length > 0
            ? {
                uncertain: true,
                uncertainAttachmentIndexes,
                error:
                  "Một số tệp chưa rõ đã gửi hay chưa (Meta không xác nhận). Kiểm tra lại đoạn chat trước khi gửi lại các tệp đó để tránh trùng.",
              }
            : {}),
        },
        { status: 207 }
      );
      res.headers.set("Server-Timing", timing.header());
      return res;
    }
    const res = NextResponse.json({ success: true, textResult, attachmentResults });
    res.headers.set("Server-Timing", timing.header());
    return res;
  } catch (error) {
    return metaSendErrorResponse(error, sendMode);
  }
}
