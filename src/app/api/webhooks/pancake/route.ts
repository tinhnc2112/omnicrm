import { NextRequest, NextResponse } from "next/server";
import { extractPhonesFromText, parseVietnameseAddress } from "@/lib/vietnameseAddressParser";

/**
 * GET: Xác thực Webhook từ Pancake (Xác thực URL)
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const mode = searchParams.get("hub.mode") || searchParams.get("mode");
  const token = searchParams.get("hub.verify_token") || searchParams.get("verify_token");
  const challenge = searchParams.get("hub.challenge") || searchParams.get("challenge");

  const VERIFY_TOKEN = process.env.PANCAKE_WEBHOOK_VERIFY_TOKEN || "pancake_crm_secret_2026";

  if (token === VERIFY_TOKEN) {
    return new NextResponse(challenge || "OK", { status: 200 });
  }

  return NextResponse.json({ status: "success", message: "Pancake Webhook endpoint is active" });
}

/**
 * POST: Nhận sự kiện thời gian thực từ Pancake:
 * - Khách nhắn tin mới trên Fanpage / Zalo OA
 * - Khách bình luận trên bài viết
 * - Đơn hàng thay đổi trạng thái / ĐVVC cập nhật mã vận đơn
 */
export async function POST(req: NextRequest) {
  try {
    const payload = await req.json();

    console.log("=== [WEBHOOK NHẬN TỪ PANCAKE] ===", JSON.stringify(payload, null, 2));

    // 1. Xử lý sự kiện tin nhắn mới (New Message)
    if (payload.type === "new_message" || payload.event === "message" || payload.message) {
      const messageContent =
        payload.message?.text || payload.content || payload.data?.text || "";
      const senderName =
        payload.from?.name || payload.sender?.name || payload.customer?.name || "Khách Hàng";
      const senderId = payload.from?.id || payload.sender?.id || payload.customer?.id;

      // Smart Regex: Tự động trích xuất SĐT và bóc tách địa chỉ
      const detectedPhones = extractPhonesFromText(messageContent);
      const parsedAddress = parseVietnameseAddress(messageContent);

      const processedMessage = {
        senderId,
        senderName,
        content: messageContent,
        detectedPhones,
        parsedAddress,
        receivedAt: new Date().toISOString(),
      };

      console.log("-> Đã bóc tách tin nhắn:", processedMessage);

      // (Ở môi trường có Database / Socket.io, lưu vào PostgreSQL và bắn socket lên FE)
      return NextResponse.json({
        status: "success",
        event: "message_processed",
        data: processedMessage,
      });
    }

    // 2. Xử lý sự kiện cập nhật đơn hàng từ Pancake POS / ĐVVC
    if (payload.type === "order_update" || payload.event === "order") {
      const orderCode = payload.order?.code || payload.order_id;
      const status = payload.order?.status || payload.status;
      const trackingCode = payload.order?.tracking_code || payload.tracking_number;

      console.log(`-> Cập nhật đơn hàng ${orderCode}: Trạng thái ${status}, Mã vận đơn ${trackingCode}`);

      return NextResponse.json({
        status: "success",
        event: "order_updated",
        orderCode,
        status,
        trackingCode,
      });
    }

    return NextResponse.json({ status: "success", received: true });
  } catch (error: any) {
    console.error("Lỗi xử lý Webhook Pancake:", error);
    return NextResponse.json({ status: "error", message: error.message }, { status: 500 });
  }
}
