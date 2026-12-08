import { NextRequest, NextResponse } from "next/server";
import { metaClient } from "@/lib/metaFacebookClient";
import { getFbWebhookConfig } from "@/lib/webhookConfig";
import { RequestTiming } from "@/lib/timing";
import {
  invalidateThreadControl,
  isThreadControlCached,
  isThreadControlError,
  markThreadControlOwned,
} from "@/lib/threadControlCache";
import { isHttpsOrLocalhostUrl } from "@/lib/securityUtils";
import { appendSentFacebookMessage } from "@/lib/realConversationsStore";

function metaSendErrorResponse(error: any) {
  const metaCode = error?.metaCode;
  const metaSubcode = error?.metaSubcode;
  console.error("Gửi tin Facebook thất bại:", { metaCode, metaSubcode, message: error?.message });
  if (metaCode === 27 || metaCode === 2018464 || metaSubcode === 2018464) {
    return NextResponse.json({ success:false, code:"THREAD_CONTROL_NOT_DEFAULT_APP", metaCode, metaSubcode,
      error:"Không gửi được vì Conversation Routing chưa bật hoặc OmniCRM chưa phải ứng dụng mặc định của Trang. Vào Cài đặt Trang → Tin nhắn nâng cao (Conversation Routing) → chọn Omni CRM làm ứng dụng mặc định, rồi gửi lại. Khi đó AI Meta có thể không còn tự giữ/trả lời các đoạn chat mới." }, { status:409 });
  }
  if (metaSubcode === 2018300) {
    return NextResponse.json({ success:false, code:"THREAD_CONTROLLED_BY_ANOTHER_APP", metaCode, metaSubcode,
      error:"Không gửi được vì một ứng dụng khác đang kiểm soát đoạn chat này. Vào Cài đặt Trang → Tin nhắn nâng cao (Conversation Routing) → chọn Omni CRM làm ứng dụng mặc định, rồi gửi lại. Khi đó AI Meta có thể không còn tự giữ/trả lời các đoạn chat mới." }, { status:409 });
  }
  if (metaCode === 10 && [2018278, 2534022, 2018065].includes(metaSubcode)) {
    return NextResponse.json({ success:false, code:"OUTSIDE_24H_WINDOW", metaCode, metaSubcode,
      error:"Không gửi được tin thường vì khách chưa nhắn lại trong 24 giờ gần nhất. Chỉ tick “Gửi dạng cập nhật đơn hàng” nếu nội dung thật sự là cập nhật trạng thái đơn; tin chat thường phải chờ khách nhắn lại hoặc dùng mẫu Utility đã duyệt." }, { status:422 });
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
    error: error?.message || "Meta từ chối gửi tin nhắn." }, { status:502 });
}

export async function POST(req: NextRequest) {
  const timing = new RequestTiming();
  try {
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
    const asOrderUpdate = body.asOrderUpdate === true;

    if (!pageAccessToken || !recipientPsid || (!text.trim() && attachments.length === 0)) {
      return NextResponse.json(
        { error: "Vui lòng cung cấp recipientPsid và nội dung tin nhắn hoặc file đính kèm" },
        { status: 400 }
      );
    }

    const pageId = channelPage?.pageId || config.pageId || "";

    // take_thread_control only when ownership is not cached (10 min);
    // a thread-control error from Graph invalidates the cache and the
    // send is retried once after re-taking control.
    const ensureThreadControl = async (force: boolean): Promise<void> => {
      if (!pageId) return;
      if (!force && isThreadControlCached(pageId, recipientPsid)) return;
      try {
        await metaClient.takeThreadControl(pageId, pageAccessToken, recipientPsid);
        markThreadControlOwned(pageId, recipientPsid);
      } catch (takeErr) {
        const metaCode = (takeErr as { metaCode?: number })?.metaCode;
        const metaSubcode = (takeErr as { metaSubcode?: number })?.metaSubcode;
        if (metaCode === 27 || metaCode === 2018464 || metaSubcode === 2018464) {
          throw takeErr;
        }
        console.error("Lỗi lấy quyền điều khiển đoạn chat (vẫn thử gửi):", { metaCode, metaSubcode });
      }
    };

    const sendWithThreadRetry = async <T,>(fn: () => Promise<T>): Promise<T> => {
      await ensureThreadControl(false);
      try {
        return await fn();
      } catch (err) {
        if (!pageId || !isThreadControlError(err)) throw err;
        invalidateThreadControl(pageId, recipientPsid);
        await ensureThreadControl(true);
        return fn();
      }
    };

    const persistSent = async (messageId: string, label: string) => {
      try {
        await appendSentFacebookMessage({
          pageId,
          pageName: channelPage?.pageName || config.pageName || "Fanpage",
          recipientPsid,
          messageId,
          text: label,
        });
      } catch (e) {
        console.error("Lỗi lưu tin đã gửi vào store:", e instanceof Error ? e.message : e);
      }
    };

    let textResult: { message_id?: string } | null = null;
    if (text.trim()) {
      textResult = await sendWithThreadRetry(() =>
        asOrderUpdate
          ? metaClient.sendOrderUpdateMessage(pageAccessToken, recipientPsid, text)
          : metaClient.sendMessage(pageAccessToken, recipientPsid, text)
      );
      timing.mark("graph");
      if (textResult?.message_id) {
        await persistSent(textResult.message_id, text.trim());
        timing.mark("db");
      }
    }

    const attachmentResults: unknown[] = [];
    for (const att of attachments) {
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

      if (!attUrl.startsWith("http")) continue;
      try {
        const attRes = await sendWithThreadRetry(() =>
          metaClient.sendAttachment(pageAccessToken, recipientPsid, attType, attUrl)
        );
        attachmentResults.push(attRes);
        if (attRes?.message_id) {
          await persistSent(
            attRes.message_id,
            attType === "image" ? "[Hình ảnh]" : attType === "video" ? "[Video]" : attType === "audio" ? "[File âm thanh]" : "[Tệp đính kèm]"
          );
        }
      } catch (e) {
        if (!textResult) throw e;
        const err = e as { metaCode?: number; metaSubcode?: number };
        console.error("Lỗi gửi đính kèm lên Meta:", { metaCode: err?.metaCode, metaSubcode: err?.metaSubcode });
      }
    }
    timing.mark("attachments");
    timing.log("facebook-send");
    const res = NextResponse.json({ success: true, textResult, attachmentResults });
    res.headers.set("Server-Timing", timing.header());
    return res;
  } catch (error) {
    return metaSendErrorResponse(error);
  }
}
