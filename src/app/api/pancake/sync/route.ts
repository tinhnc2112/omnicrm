import { NextRequest, NextResponse } from "next/server";
import { PancakeApiClient } from "@/lib/pancakeApiClient";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, config, payload } = body;

    const client = new PancakeApiClient(config || {});

    // Action 1: Đồng bộ sản phẩm từ Pancake POS
    if (action === "SYNC_PRODUCTS") {
      const products = await client.getPosProducts(config.posShopId, config.posApiKey);
      return NextResponse.json({ status: "success", data: products });
    }

    // Action 2: Lấy hội thoại thật từ Pancake Pages
    if (action === "SYNC_CONVERSATIONS") {
      const conversations = await client.getConversations(
        payload.pageId,
        config.pageAccessToken
      );
      return NextResponse.json({ status: "success", data: conversations });
    }

    // Action 3: Gửi tin nhắn trả lời thật sang Fanpage
    if (action === "SEND_MESSAGE") {
      const result = await client.sendMessage(
        payload.pageId,
        payload.conversationId,
        payload.text,
        config.pageAccessToken
      );
      return NextResponse.json({ status: "success", data: result });
    }

    // Action 4: Tạo đơn hàng đẩy sang Pancake POS thật
    if (action === "CREATE_ORDER") {
      const orderResult = await client.createPosOrder(
        payload.orderData,
        config.posShopId,
        config.posApiKey
      );
      return NextResponse.json({ status: "success", data: orderResult });
    }

    return NextResponse.json({ status: "error", message: "Hành động không hợp lệ" }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ status: "error", message: error.message }, { status: 500 });
  }
}
