import { NextRequest, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { extractAddressCandidates, type AddressCandidate } from "@/lib/addressCandidates";

function phoneKey(raw?: string | null): string {
  const digits = (raw || "").replace(/\D/g, "").replace(/^84/, "0");
  return digits.length >= 9 ? digits.slice(-9) : "";
}

/**
 * GET /api/customers/address-candidates?customerId=...&phone=...
 * Chỉ đọc: trả địa chỉ khách đã gửi trong các hội thoại của đúng khách
 * (khớp customerId trước; không có thì khớp SĐT), mới nhất trước.
 * Dùng cho hộp sửa đơn mở từ tab Đơn hàng khi tin nhắn chưa tải ở client.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const customerId = (searchParams.get("customerId") || "").trim().slice(0, 200);
    const phone = phoneKey(searchParams.get("phone"));
    if (!customerId && !phone) {
      return NextResponse.json(
        { success: false, error: "Thiếu customerId hoặc số điện thoại" },
        { status: 400 }
      );
    }

    const prisma = getPrisma();
    let customerIds = customerId ? [customerId] : [];
    let conversations = customerId
      ? await prisma.conversation.findMany({
          where: { customerId },
          select: { id: true, customerId: true },
          orderBy: { lastMessageAt: "desc" },
          take: 10,
        })
      : [];

    if (conversations.length === 0 && phone) {
      const customers = await prisma.customer.findMany({
        where: { phone: { contains: phone } },
        select: { id: true, phone: true },
        take: 20,
      });
      customerIds = customers
        .filter((c: any) => phoneKey(c.phone) === phone)
        .map((c: any) => c.id);
      if (customerIds.length > 0) {
        conversations = await prisma.conversation.findMany({
          where: { customerId: { in: customerIds } },
          select: { id: true, customerId: true },
          orderBy: { lastMessageAt: "desc" },
          take: 10,
        });
      }
    }

    const allCandidates: AddressCandidate[] = [];
    for (const conv of conversations) {
      const rows = await prisma.message.findMany({
        where: { conversationId: conv.id, senderType: "CUSTOMER" },
        orderBy: [{ createdAt: "desc" }, { seq: "desc" }],
        take: 100,
        select: {
          id: true,
          senderType: true,
          content: true,
          createdAt: true,
          seq: true,
          detectedAddress: true,
        },
      });
      const messages = rows.reverse().map((m: any) => {
        let detectedAddress = null;
        if (typeof m.detectedAddress === "string") {
          try {
            detectedAddress = JSON.parse(m.detectedAddress);
          } catch {
            detectedAddress = null;
          }
        } else {
          detectedAddress = m.detectedAddress;
        }
        return {
          id: m.id,
          senderType: m.senderType,
          content: m.content || "",
          createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : "",
          seq: m.seq || 0,
          detectedAddress,
        };
      });
      allCandidates.push(...extractAddressCandidates(messages, 5));
    }

    const byKey = new Map<string, (typeof allCandidates)[number]>();
    for (const c of allCandidates) {
      const key = c.fullText.toLowerCase().replace(/\s+/g, " ").trim();
      const prev = byKey.get(key);
      if (!prev || new Date(c.sentAt || 0).getTime() > new Date(prev.sentAt || 0).getTime()) {
        byKey.set(key, c);
      }
    }
    const candidates = [...byKey.values()]
      .sort(
        (a, b) =>
          new Date(b.sentAt || 0).getTime() - new Date(a.sentAt || 0).getTime()
      )
      .slice(0, 5);

    return NextResponse.json({
      success: true,
      candidates,
      conversationIds: conversations.map((c: any) => c.id),
    });
  } catch (error) {
    console.error("Lỗi tải địa chỉ khách đã gửi:", error);
    return NextResponse.json(
      { success: false, error: "Không tải được địa chỉ khách đã gửi" },
      { status: 500 }
    );
  }
}
