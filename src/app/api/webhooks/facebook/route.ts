import { NextRequest, NextResponse } from "next/server";
import { extractPhonesFromText, parseVietnameseAddress } from "@/lib/vietnameseAddressParser";

/**
 * 1. GET: Xác thực Webhook với Meta for Developers
 * Meta sẽ gửi request: GET /api/webhooks/facebook?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const VERIFY_TOKEN = process.env.FB_WEBHOOK_VERIFY_TOKEN || "omnicrm_fb_webhook_2026";

  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    console.log("=== [META WEBHOOK VERIFIED THÀNH CÔNG] ===");
    // Trả về đúng mã challenge dạng plain text theo chuẩn Meta
    return new Response(challenge || "", { status: 200 });
  }

  return new Response("Forbidden", { status: 403 });
}

/**
 * 2. POST: Đón nhận tin nhắn theo thời gian thực từ khách hàng trên Facebook Messenger
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    // Kiểm tra xem payload có phải từ Facebook Page gửi sang không
    if (body.object === "page") {
      for (const entry of body.entry) {
        const pageId = entry.id;

        // Lặp qua danh sách tin nhắn nhận được
        if (entry.messaging && Array.isArray(entry.messaging)) {
          for (const event of entry.messaging) {
            const senderPsid = event.sender?.id; // ID người gửi (Page-Scoped ID)
            const recipientId = event.recipient?.id;
            const messageText = event.message?.text;

            // Bỏ qua tin nhắn do chính Fanpage gửi đi hoặc tin nhắn rỗng
            if (!messageText || senderPsid === pageId) continue;

            console.log(`=== [TIN NHẮN MỚI TỪ FACEBOOK] ===`);
            console.log(`Từ PSID: ${senderPsid}`);
            console.log(`Nội dung: ${messageText}`);

            // Áp dụng Smart Regex trích xuất SĐT & bóc tách địa chỉ Việt Nam
            const detectedPhones = extractPhonesFromText(messageText);
            const parsedAddress = parseVietnameseAddress(messageText);

            if (detectedPhones.length > 0) {
              console.log(`-> Phát hiện số điện thoại: ${detectedPhones.join(", ")}`);
            }
            if (parsedAddress) {
              console.log(`-> Chuẩn hóa địa chỉ: ${parsedAddress.fullText}`);
            }

            // Ghi chú: Dữ liệu này được lưu trữ vào DB hoặc truyền qua WebSocket lên giao diện Chat 3 cột
          }
        }
      }

      // Meta yêu cầu phản hồi 200 OK trong vòng dưới 20 giây để xác nhận đã nhận được tin nhắn
      return new Response("EVENT_RECEIVED", { status: 200 });
    }

    return new Response("Not Found", { status: 404 });
  } catch (error: any) {
    console.error("Lỗi xử lý Facebook Webhook:", error);
    return new Response("Internal Server Error", { status: 500 });
  }
}
