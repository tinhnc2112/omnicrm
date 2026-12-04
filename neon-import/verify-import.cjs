// verify-import.cjs — Kiểm chứng import trên Neon: đếm đủ 22 bảng + spot-check liên kết.
// CHẠY: node neon-import\run-with-env.cjs node neon-import\verify-import.cjs
// Chỉ đọc, không ghi.
"use strict";
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
(async () => {
  const models = ["role", "user", "channel", "warehouse", "product", "productVariant", "productInventory", "customer", "conversation", "message", "tag", "conversationTag", "order", "orderItem", "shippingCarrierConfig", "allowedAccount", "otpCode", "otpSendLog", "session", "appConfig", "quickReply", "postState"];
  console.log("== Đếm 22 bảng ==");
  for (const m of models) {
    try {
      const c = await db[m].count();
      console.log(m + ": " + c);
    } catch (e) {
      console.log(m + ": ERROR " + (e.code || e.message));
    }
  }
  console.log("== Spot-check liên kết ==");
  // 1. Một hội thoại bất kỳ: đếm tin nhắn của nó
  const conv = await db.conversation.findFirst({ orderBy: { updatedAt: "desc" } });
  if (conv) {
    const mc = await db.message.count({ where: { conversationId: conv.id } });
    console.log("conv mới nhất id=" + conv.id + " | messages=" + mc + " | lastMessageTime=" + conv.lastMessageTime);
    const firstMsg = await db.message.findFirst({ where: { conversationId: conv.id }, orderBy: { seq: "asc" } });
    if (firstMsg) console.log("  tin đầu: seq=" + firstMsg.seq + " sender=" + firstMsg.senderType + " createdAt=" + firstMsg.createdAt.toISOString());
  } else { console.log("conv: KHÔNG có hội thoại nào"); }
  // 2. Một đơn bất kỳ: đếm orderItem
  const ord = await db.order.findFirst({ orderBy: { createdAt: "desc" } });
  if (ord) {
    const ic = await db.orderItem.count({ where: { orderId: ord.id } });
    console.log("order mới nhất id=" + ord.id + " | items=" + ic + " | total=" + ord.totalAmount + " | status=" + ord.status);
  } else { console.log("order: KHÔNG có đơn nào"); }
  // 3. Khách placeholder (từ đơn, không có trong kho khách gốc): đếm khách có tên bắt đầu bằng "Khách" hoặc customerId dạng placeholder
  const phCust = await db.customer.count({ where: { OR: [{ name: { startsWith: "Khách" } }, { id: { startsWith: "cust_" } }] } });
  console.log("khách placeholder (tên Khách* hoặc id cust_*): " + phCust);
  // 4. Kênh placeholder isConnected=false
  const phChan = await db.channel.count({ where: { isConnected: false } });
  console.log("kênh placeholder isConnected=false: " + phChan);
  // 5. Sản phẩm placeholder isActive=false
  const phProd = await db.product.count({ where: { isActive: false } });
  console.log("sản phẩm placeholder isActive=false: " + phProd);
  // 6. Tin nhắn có createdAt tổng hợp (tất cả đều tổng hợp theo thiết kế) — đếm tin có seq
  const seqCount = await db.message.count({ where: { seq: { not: null } } });
  console.log("tin nhắn có seq: " + seqCount);
  await db.$disconnect();
})().catch((e) => { console.error("FAIL: " + (e.message || e)); process.exit(1); });
