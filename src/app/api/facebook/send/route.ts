import { NextRequest, NextResponse } from "next/server";
import { metaClient } from "@/lib/metaFacebookClient";
import { getFbWebhookConfig, getAllConnectedPages } from "@/lib/webhookConfig";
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
  try {
    const body = await req.json();
    const config = await getFbWebhookConfig();

    // Token KHONG lay tu body nua (ai goi API cung co the gui mao danh bat ky trang nao).
    // Trang gui = trang cua hoi thoai (channelId fb_<pageId>), mac dinh la trang chinh.
    const channelId = body.channelId as string | undefined;
    const channelPage = channelId
      ? (await getAllConnectedPages()).find((p) => `fb_${p.pageId}` === channelId)
      : undefined;
    if (channelId && !channelPage) {
      return NextResponse.json({ success:false, code:"CHANNEL_NOT_FOUND", error:"Không tìm thấy Trang của hội thoại này trong OmniCRM." }, { status:400 });
    }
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

    // Lấy lại quyền điều khiển đoạn chat trước khi gửi (Handover Protocol).
    // Meta AI (Business Agent) trên Trang có thể đang giữ đoạn chat — chỉ
    // ứng dụng mặc định mới được phép lấy lại quyền bằng take_thread_control.
    const pageId = channelPage?.pageId || config.pageId;
    if (pageId) {
      try {
        await metaClient.takeThreadControl(pageId, pageAccessToken, recipientPsid);
      } catch (takeErr: any) {
        const metaCode = takeErr?.metaCode;
        const metaSubcode = takeErr?.metaSubcode;
        if (metaCode === 27 || metaCode === 2018464 || metaSubcode === 2018464) {
          // OmniCRM chưa phải ứng dụng mặc định của Trang (Conversation
          // Routing chưa bật / app không phải mặc định) — không cố gửi
          // (sẽ lỗi #10 "another app is controlling this thread"), báo rõ
          // để đổi trong Cài đặt Trang rồi gửi lại.
          return NextResponse.json(
            {
              success: false,
              code: "THREAD_CONTROL_NOT_DEFAULT_APP",
              error:
                "Không gửi được tin nhắn vì một ứng dụng khác đang kiểm soát đoạn chat này, và OmniCRM chưa phải là ứng dụng mặc định của Trang. Để gửi được: vào Cài đặt Trang → Tin nhắn nâng cao (Conversation Routing) → chọn Omni CRM làm ứng dụng mặc định, rồi gửi lại.",
            },
            { status: 409 }
          );
        }
        // Lỗi khác (vd đoạn chat đã do app này kiểm soát, hoặc lỗi tạm
        // thời) → vẫn thử gửi như cũ, để kết quả gửi quyết định.
        console.error("Lỗi lấy quyền điều khiển đoạn chat (vẫn thử gửi):", { metaCode, metaSubcode, message: takeErr?.message });
      }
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
            pageId: channelPage?.pageId || config.pageId || "",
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
                  pageId: channelPage?.pageId || config.pageId || "",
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
            if (!textResult) throw e;
            console.error("Lỗi gửi đính kèm lên Meta:", { metaCode:e?.metaCode, metaSubcode:e?.metaSubcode, message:e?.message });
          }
        }
      }
    }

    return NextResponse.json({ success: true, textResult, attachmentResults });
  } catch (error: any) {
    return metaSendErrorResponse(error);
  }
}
