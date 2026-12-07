// Su kien van chuyen SPX hien trong timeline hoi thoai.
//
// Ly do ton tai: Meta doi khi khong tra noi dung tin template SPX qua
// Graph API (tin chi con chu chung "Tin nhắn Facebook"), va cung co
// truong hop Meta khong giao tin template nao. Du lieu SPX that
// (pickup/delivering/delivered/returned) la nguon dang tin cay de hien
// trang thai giao hang trong hoi thoai. Day la su kien HE THONG noi bo,
// khong phai tin khach/Trang gui va khong gui gi cho khach.
//
// Chong trung: id + externalMsgId xac dinh theo ma van don + loai moc.
// Refresh/tra cuu chay bao nhieu lan cung chi co 1 su kien cho moi moc.

export type SpxConversationEventKind =
  | "PICKED_UP"
  | "DELIVERING"
  | "DELIVERED"
  | "RETURNED";

export interface SpxConversationEventInput {
  pickupTime?: number;
  deliveredTime?: number;
  returnedTime?: number;
  events?: Array<{
    timeUnix?: number;
    status?: string;
    description?: string;
    code?: string;
  }>;
}

export interface SpxConversationEvent {
  id: string;
  kind: SpxConversationEventKind;
  content: string;
  createdAt: Date;
}

export interface SpxConversationSyncResult {
  linked: boolean;
  conversationId?: string;
  created: number;
  updated: number;
  unchanged: number;
  kinds: SpxConversationEventKind[];
  reason?: string;
}

const KIND_LABEL: Record<SpxConversationEventKind, string> = {
  PICKED_UP: "SPX đã lấy hàng, đang giao",
  DELIVERING: "Đang giao hàng",
  DELIVERED: "Đã giao thành công",
  RETURNED: "Đơn đã hoàn về",
};

function validUnixSeconds(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  // Moc SPX la Unix seconds. Chan gia tri bat thuong de khong tao su
  // kien sai ngay (truoc 2020 hoac sau 2100).
  if (n < 1577836800 || n > 4102444800) return null;
  return Math.floor(n);
}

function deliveringUnix(info: SpxConversationEventInput): number | null {
  const candidates: number[] = [];
  for (const event of info.events || []) {
    const text = `${event.status || ""} ${event.description || ""} ${event.code || ""}`
      .toLowerCase();
    const isDelivering =
      /\bdelivering\b/.test(text) ||
      text.includes("out for delivery") ||
      text.includes("đang giao") ||
      text.includes("dang giao");
    const isDelivered =
      /\bdelivered\b/.test(text) ||
      text.includes("giao thành công") ||
      text.includes("giao thanh cong");
    if (!isDelivering || isDelivered) continue;
    const t = validUnixSeconds(event.timeUnix);
    if (t) candidates.push(t);
  }
  // Moc dang giao som nhat la luc bat dau giao; cac moc sau khong tao
  // them su kien trung loai.
  return candidates.length ? Math.min(...candidates) : null;
}

export function buildSpxConversationEvents(
  trackingCode: string,
  info: SpxConversationEventInput
): SpxConversationEvent[] {
  const tracking = String(trackingCode || "").trim().toUpperCase();
  if (!tracking.startsWith("SPX")) return [];

  const byKind = new Map<SpxConversationEventKind, number>();
  const pickup = validUnixSeconds(info.pickupTime);
  const delivering = deliveringUnix(info);
  const delivered = validUnixSeconds(info.deliveredTime);
  const returned = validUnixSeconds(info.returnedTime);
  if (pickup) byKind.set("PICKED_UP", pickup);
  if (delivering) byKind.set("DELIVERING", delivering);
  if (delivered) byKind.set("DELIVERED", delivered);
  if (returned) byKind.set("RETURNED", returned);

  return [...byKind.entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([kind, unix]) => ({
      id: `spx_event_${tracking}_${kind}`,
      kind,
      content: `Cập nhật vận chuyển: ${KIND_LABEL[kind]} • ${tracking}`,
      createdAt: new Date(unix * 1000),
    }));
}

function normalizePhone(value: unknown): string {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("84") && digits.length === 11) digits = `0${digits.slice(2)}`;
  return digits.length === 10 && digits.startsWith("0") ? digits : "";
}

function narrowByChannel(conversations: any[], order: any): any[] {
  const channelId = String(order?.channelId || "");
  const pageId = String(order?.pageId || "");
  if (!channelId && !pageId) return conversations;
  const narrowed = conversations.filter((c) => {
    const externalId = String(c.channel?.externalId || "");
    return (
      (channelId && (c.channelId === channelId || externalId === channelId)) ||
      (pageId && (c.channelId === pageId || c.channelId === `fb_${pageId}` || externalId === pageId))
    );
  });
  return narrowed.length ? narrowed : conversations;
}

async function findConversations(prisma: any, customerIds: string[]): Promise<any[]> {
  if (!customerIds.length) return [];
  const rows = await prisma.conversation.findMany({
    where: { customerId: { in: [...new Set(customerIds)] } },
    select: {
      id: true,
      customerId: true,
      channelId: true,
      channel: { select: { externalId: true } },
    },
    orderBy: { lastMessageAt: "desc" },
    take: 20,
  });
  // Hoi thoai binh luan gom nhieu nguoi tren 1 bai — khong bao gio gan
  // su kien van chuyen cua 1 khach vao do.
  return rows.filter((c: any) => !String(c.id).startsWith("fb_comment_"));
}

async function resolveConversationId(prisma: any, order: any): Promise<string | null> {
  if (!order) return null;

  // 1) Lien ket chac nhat: cung customerId. Neu khach co nhieu hoi
  // thoai thi chi dung khi kenh/trang cua don loc con dung 1 hoi thoai.
  if (order.customerId) {
    const direct = narrowByChannel(
      await findConversations(prisma, [String(order.customerId)]),
      order
    );
    if (direct.length === 1) return direct[0].id;
    if (direct.length > 1) return null;
  }

  // 2) Don tao tu SDT co the thuoc khach fb_phone_* rieng, trong khi
  // hoi thoai thuoc khach Facebook co cung SDT. Chi gan khi SDT chuan
  // hoa dan toi dung 1 hoi thoai (sau khi loc kenh); khong doan theo ten.
  const phone = normalizePhone(order.customerPhone || order.receiverPhone);
  if (!phone) return null;
  const variants = [phone, `84${phone.slice(1)}`, `+84${phone.slice(1)}`];
  const customers = await prisma.customer.findMany({
    where: {
      OR: [
        { phone: { in: variants } },
        { secondaryPhone: { in: variants } },
      ],
    },
    select: { id: true },
    take: 20,
  });
  const byPhone = narrowByChannel(
    await findConversations(
      prisma,
      customers.map((c: any) => c.id)
    ),
    order
  );
  return byPhone.length === 1 ? byPhone[0].id : null;
}

export async function syncSpxConversationEvents(
  prisma: any,
  args: {
    trackingCode: string;
    info: SpxConversationEventInput;
    order?: any;
    conversationId?: string;
    requireGenericNearDelivered?: boolean;
  }
): Promise<SpxConversationSyncResult> {
  const trackingCode = String(args.trackingCode || "").trim().toUpperCase();
  const empty: SpxConversationSyncResult = {
    linked: false,
    created: 0,
    updated: 0,
    unchanged: 0,
    kinds: [],
  };
  if (!trackingCode.startsWith("SPX")) return { ...empty, reason: "no_tracking" };
  if (String(args.order?.status || "") === "CANCELLED") {
    return { ...empty, reason: "cancelled" };
  }

  const events = buildSpxConversationEvents(trackingCode, args.info);
  if (!events.length) return { ...empty, reason: "no_verified_milestone" };

  let conversationId = args.conversationId || null;
  if (conversationId) {
    const exists = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { id: true },
    });
    if (!exists || conversationId.startsWith("fb_comment_")) {
      return { ...empty, reason: "conversation_not_found" };
    }
  } else {
    conversationId = await resolveConversationId(prisma, args.order);
  }
  if (!conversationId) return { ...empty, reason: "unlinked_or_ambiguous" };

  // Ca legacy khong co don trong app chi duoc backfill khi tin generic
  // cua Trang khop moc giao thanh cong SPX trong 30 phut. Day la bang
  // chung lien ket, khong suy doan theo ten khach.
  if (args.requireGenericNearDelivered) {
    const delivered = events.find((e) => e.kind === "DELIVERED");
    if (!delivered) return { ...empty, reason: "no_delivered_milestone" };
    const from = new Date(delivered.createdAt.getTime() - 30 * 60 * 1000);
    const to = new Date(delivered.createdAt.getTime() + 30 * 60 * 1000);
    const proof = await prisma.message.findFirst({
      where: {
        conversationId,
        senderType: "AGENT",
        content: "Tin nhắn Facebook",
        createdAt: { gte: from, lte: to },
      },
      select: { id: true },
    });
    if (!proof) return { ...empty, reason: "generic_proof_not_found" };
  }

  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let changed = false;

  for (const event of events) {
    const existing = await prisma.message.findUnique({
      where: { id: event.id },
      select: {
        id: true,
        conversationId: true,
        content: true,
        createdAt: true,
        senderType: true,
      },
    });
    const attachments = [
      {
        type: "SPX_EVENT",
        kind: event.kind,
        trackingCode,
        orderCode: args.order?.code || args.order?.orderCode || null,
      },
    ];

    if (!existing) {
      const last = await prisma.message.findFirst({
        where: { conversationId },
        orderBy: { seq: "desc" },
        select: { seq: true },
      });
      try {
        await prisma.message.create({
          data: {
            id: event.id,
            conversationId,
            senderType: "SYSTEM",
            senderName: "SPX • Cập nhật vận chuyển",
            content: event.content,
            attachments,
            seq: (last?.seq || 0) + 1,
            isPhoneDetected: false,
            detectedPhones: [],
            detectedAddress: null,
            externalMsgId: event.id,
            isRead: true,
            createdAt: event.createdAt,
          },
        });
        created += 1;
        changed = true;
      } catch (e: any) {
        // Hai refresh chay song song co the cung tao 1 id xac dinh.
        // P2002 o day nghia la ban kia da tao xong — tinh la khong doi,
        // khong de loi nay lam hong ca lan refresh.
        if (e?.code !== "P2002") throw e;
        unchanged += 1;
      }
      continue;
    }

    const same =
      existing.conversationId === conversationId &&
      existing.senderType === "SYSTEM" &&
      existing.content === event.content &&
      new Date(existing.createdAt).getTime() === event.createdAt.getTime();
    if (same) {
      unchanged += 1;
      continue;
    }
    // Chi sua chinh su kien he thong xac dinh nay (vd SPX hieu chinh
    // moc gio). Khong bao gio ghi de tin khach/Trang.
    if (existing.senderType !== "SYSTEM") {
      unchanged += 1;
      continue;
    }
    await prisma.message.update({
      where: { id: event.id },
      data: {
        conversationId,
        senderName: "SPX • Cập nhật vận chuyển",
        content: event.content,
        attachments,
        externalMsgId: event.id,
        isRead: true,
        createdAt: event.createdAt,
      },
    });
    updated += 1;
    changed = true;
  }

  {
    // Dong bo snippet danh sach hoi thoai voi su kien van chuyen khi
    // su kien la tin cuoi, hoac tin cuoi la ban generic cua chinh moc
    // do (Meta gui sau moc SPX vai chuc giay). Neu khach da nhan sau
    // do thi giu nguyen snippet; chi cham updatedAt khi vua tao/sua su
    // kien lich su de delta poll tai ve client dang mo.
    const [latest, conversation] = await Promise.all([
      prisma.message.findFirst({
        where: { conversationId },
        orderBy: [{ createdAt: "desc" }, { seq: "desc" }],
        select: { id: true, content: true, createdAt: true, senderType: true },
      }),
      prisma.conversation.findUnique({
        where: { id: conversationId },
        select: { snippet: true, lastMessageAt: true },
      }),
    ]);
    const latestEvent = events[events.length - 1];
    const latestIsEvent = latest?.id === latestEvent.id;
    const latestIsMatchedGeneric =
      latest?.senderType === "AGENT" &&
      latest?.content === "Tin nhắn Facebook" &&
      Math.abs(
        new Date(latest.createdAt).getTime() - latestEvent.createdAt.getTime()
      ) <=
        30 * 60 * 1000;
    if (latest && (latestIsEvent || latestIsMatchedGeneric)) {
      const desiredLastMessageAt = latestIsEvent
        ? latest.createdAt
        : latest.createdAt;
      if (
        conversation?.snippet !== latestEvent.content ||
        !conversation?.lastMessageAt ||
        new Date(conversation.lastMessageAt).getTime() !==
          new Date(desiredLastMessageAt).getTime()
      ) {
        await prisma.conversation.update({
          where: { id: conversationId },
          data: {
            snippet: latestEvent.content,
            lastMessageAt: desiredLastMessageAt,
            lastMessageSenderType: "SYSTEM",
          },
        });
      } else if (changed) {
        await prisma.conversation.update({
          where: { id: conversationId },
          data: { unreadCount: { increment: 0 } },
        });
      }
    } else if (changed) {
      await prisma.conversation.update({
        where: { id: conversationId },
        data: { unreadCount: { increment: 0 } },
      });
    }
  }

  return {
    linked: true,
    conversationId,
    created,
    updated,
    unchanged,
    kinds: events.map((e) => e.kind),
  };
}
