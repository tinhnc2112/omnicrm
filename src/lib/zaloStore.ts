/**
 * Ghi tin nhan Zalo ca nhan (day tu zalo-sidecar) vao kho hoi thoai chung
 * (Neon) — cung dinh dang voi tin Facebook de man Hoi thoai, poll 5s,
 * tao don, chat nhanh dung lai duoc ngay khong can sua them.
 * GĐ2: ruot doi sang Prisma, giu nguyen ten ham + hanh vi.
 */
import { TelecomCarrier } from "@/types";
import {
  detectCarrier,
  extractPhonesFromText,
  parseVietnameseAddress,
} from "./vietnameseAddressParser";
import { maybeCreateOrderFromPhone } from "./autoOrderFromPhone";
import { getPrisma } from "./prisma";
import { nextUnreadCount } from "./conversationUnreadLogic.js";
import { zaloGroupSenderCustomerId } from "./zaloGroupIdentity";

export interface ZaloIncomingEvent {
  msgId: string;
  threadId: string;
  threadType: "user" | "group";
  isSelf: boolean;
  senderId: string;
  senderName?: string | null;
  text?: string;
  attachmentKind?: "IMAGE" | "FILE" | null;
  timestamp: number;
}

function zaloAvatarUrl(name: string) {
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=0068FF&color=ffffff&size=128&bold=true`;
}

async function ensureZaloChannel(): Promise<void> {
  const prisma = getPrisma();
  await prisma.channel.upsert({
    where: { id: "zalo-personal" },
    create: {
      id: "zalo-personal",
      type: "ZALO_PERSONAL",
      name: "Zalo cá nhân",
      externalId: "zalo-personal",
      avatar: "",
      accessToken: "",
      isConnected: true,
      isCombined: false,
    },
    update: {},
  });
}

async function nextSeq(conversationId: string): Promise<number> {
  const prisma = getPrisma();
  const last = await prisma.message.findFirst({
    where: { conversationId },
    orderBy: { seq: "desc" },
    select: { seq: true },
  });
  return (last?.seq ?? -1) + 1;
}

// Luu tin do chinh minh gui tu app (goi tu /api/zalo/send sau khi
// sidecar gui thanh cong). Khong co buoc nay, tin gui tu app chi nam trong
// bo nho trinh duyet va bi poll 5s ghi de mat.
export async function appendOwnZaloMessage(
  threadId: string,
  threadType: "user" | "group",
  text: string
) {
  const prisma = getPrisma();
  await ensureZaloChannel();
  const isGroup = threadType === "group";
  const conversationId = isGroup ? `zalo_group_${threadId}` : `zalo_conv_${threadId}`;
  const customerId = isGroup ? `zalo_group_cust_${threadId}` : `zalo_cust_${threadId}`;

  let customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer) {
    const fallbackName = isGroup
      ? `Nhóm Zalo (${threadId.slice(-4)})`
      : `Khách Zalo (${threadId.slice(-4)})`;
    customer = await prisma.customer.create({
      data: {
        id: customerId,
        name: fallbackName,
        phone: null,
        carrier: "Khác",
        avatar: zaloAvatarUrl(fallbackName),
        ...(isGroup ? {} : { zaloUserId: threadId }),
        province: "",
        district: "",
        ward: "",
        detailAddress: "",
        fullAddress: null,
        totalOrders: 0,
        totalSpent: 0,
        returnRate: 0,
        isBlacklisted: false,
      },
    });
  }

  const msgTime = new Date();
  const seq = await nextSeq(conversationId);
  const newMessage = await prisma.message.create({
    data: {
      id: `zalo_msg_${Date.now()}`,
      conversationId,
      senderType: "AGENT",
      senderName: "Bạn",
      content: text,
      seq,
      isPhoneDetected: false,
      detectedPhones: [],
      externalMsgId: null,
      isRead: false,
      createdAt: msgTime,
    },
  });

  const existingConv = await prisma.conversation.findUnique({
    where: { id: conversationId },
  });
  if (existingConv) {
    // Ten/avatar khach doc tu bang Customer qua mapper (khong luu tren Conversation).
    await prisma.conversation.update({
      where: { id: conversationId },
      data: {
        snippet: text,
        lastMessageAt: msgTime,
        unreadCount: 0,
        staffReadAt: msgTime,
      },
    });
  } else {
    await prisma.conversation.create({
      data: {
        id: conversationId,
        channelId: "zalo-personal",
        customerId,
        assignedToName: "Sale Trực Tuyến",
        status: "OPEN",
        snippet: text,
        lastMessageAt: msgTime,
        unreadCount: 0,
        hasPhone: Boolean(customer.phone),
        hasOrder: false,
        isAiAgentActive: false,
      },
    });
    await prisma.conversationTag.upsert({
      where: { conversationId_tagId: { conversationId, tagId: "tag-1" } },
      create: { conversationId, tagId: "tag-1" },
      update: {},
    });
  }

  return { conversationId, messageId: newMessage.id };
}

export async function handleIncomingZaloMessage(event: ZaloIncomingEvent) {
  const prisma = getPrisma();
  await ensureZaloChannel();
  const isGroup = event.threadType === "group";
  const conversationId = isGroup
    ? `zalo_group_${event.threadId}`
    : `zalo_conv_${event.threadId}`;
  const customerId = isGroup
    ? `zalo_group_cust_${event.threadId}`
    : `zalo_cust_${event.threadId}`;
  const isSelf = event.isSelf === true;
  if (event.msgId) {
    const duplicate = await prisma.message.findUnique({
      where: { id: event.msgId },
      select: { id: true, conversationId: true },
    });
    if (duplicate) {
      return { conversationId: duplicate.conversationId, customerId, messageId: duplicate.id, duplicate: true };
    }
  }
  const text = event.text || "";
  const displayText =
    text ||
    (event.attachmentKind === "IMAGE"
      ? "[Hình ảnh]"
      : event.attachmentKind === "FILE"
        ? "[File đính kèm]"
        : "Tin nhắn Zalo");

  // 1. Kiem tra / Khoi tao Customer
  let customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer) {
    const fallbackName = isGroup
      ? `Nhóm Zalo (${event.threadId.slice(-4)})`
      : `Khách Zalo (${event.threadId.slice(-4)})`;
    // Nhom: khach dai dien giu ten nhom, khong lay ten thanh vien vua gui.
    const name = (!isGroup && !isSelf && event.senderName) || fallbackName;
    customer = await prisma.customer.create({
      data: {
        id: customerId,
        name,
        phone: null,
        carrier: "Khác",
        avatar: zaloAvatarUrl(name),
        ...(isGroup ? {} : { zaloUserId: event.threadId }),
        province: "",
        district: "",
        ward: "",
        detailAddress: "",
        fullAddress: null,
        totalOrders: 0,
        totalSpent: 0,
        returnRate: 0,
        isBlacklisted: false,
      },
    });
  } else if (
    !isGroup &&
    !isSelf &&
    event.senderName &&
    (customer.name.startsWith("Khách Zalo") || customer.name.startsWith("Nhóm Zalo"))
  ) {
    customer = await prisma.customer.update({
      where: { id: customerId },
      data: { name: event.senderName, avatar: zaloAvatarUrl(event.senderName) },
    });
  }

  // Nhom: SDT/dia chi/don gan vao khach ca nhan cua nguoi gui (senderId),
  // khong gan vao khach dai dien nhom. Khong biet senderId thi khong gan
  // cho ai va khong tu tao don.
  const senderCustomerId = zaloGroupSenderCustomerId(
    event.threadType,
    event.senderId,
    isSelf
  );
  let senderCustomer: any = null;
  if (senderCustomerId) {
    senderCustomer = await prisma.customer.findUnique({ where: { id: senderCustomerId } });
    if (!senderCustomer) {
      const senderName =
        event.senderName || `Khách Zalo (${String(event.senderId).slice(-4)})`;
      senderCustomer = await prisma.customer.create({
        data: {
          id: senderCustomerId,
          name: senderName,
          phone: null,
          carrier: "Khác",
          avatar: zaloAvatarUrl(senderName),
          zaloUserId: String(event.senderId),
          province: "",
          district: "",
          ward: "",
          detailAddress: "",
          fullAddress: null,
          totalOrders: 0,
          totalSpent: 0,
          returnRate: 0,
          isBlacklisted: false,
        },
      });
    } else if (event.senderName && senderCustomer.name.startsWith("Khách Zalo")) {
      senderCustomer = await prisma.customer.update({
        where: { id: senderCustomerId },
        data: { name: event.senderName, avatar: zaloAvatarUrl(event.senderName) },
      });
    }
  }
  const profileCustomer: any = isGroup ? senderCustomer : customer;

  // Boc tach SDT & Dia chi tu dong (chi voi tin khach gui)
  const phones = !isSelf ? extractPhonesFromText(text) : [];
  const parsedAddress = !isSelf ? parseVietnameseAddress(text) : null;
  const custPatch: any = {};
  if (profileCustomer && phones.length > 0 && !profileCustomer.phone) {
    custPatch.phone = phones[0];
    custPatch.carrier = detectCarrier(phones[0]) as TelecomCarrier;
  }
  if (profileCustomer && parsedAddress && !profileCustomer.province) {
    custPatch.province = parsedAddress.province;
    custPatch.district = parsedAddress.district;
    custPatch.ward = parsedAddress.ward;
    custPatch.detailAddress = parsedAddress.detail;
    custPatch.fullAddress = parsedAddress.fullText;
  }
  if (profileCustomer && Object.keys(custPatch).length > 0) {
    const updated = await prisma.customer.update({
      where: { id: profileCustomer.id },
      data: custPatch,
    });
    if (isGroup) senderCustomer = updated;
    else customer = updated;
  }
  const orderCustomer: any = isGroup ? senderCustomer : customer;

  // 2. Tao tin nhan moi (dedupe theo id = msgId)
  const msgTime = new Date(event.timestamp || Date.now());
  const seq = await nextSeq(conversationId);
  const newMessage = await prisma.message.upsert({
    where: { id: event.msgId || `zalo_msg_${Date.now()}` },
    create: {
      id: event.msgId || `zalo_msg_${Date.now()}`,
      conversationId,
      senderType: isSelf ? "AGENT" : "CUSTOMER",
      senderName: isSelf
        ? "Bạn"
        : isGroup
          ? event.senderName || String(event.senderId || "") || customer.name
          : customer.name,
      content: displayText,
      seq,
      isPhoneDetected: phones.length > 0,
      detectedPhones: phones,
      detectedAddress: parsedAddress ? JSON.stringify(parsedAddress) : null,
      externalMsgId: event.msgId || null,
      isRead: false,
      createdAt: msgTime,
    },
    update: {},
  });

  // 3. Cap nhat hoac tao moi Hoi thoai
  const tagIds = ["tag-1"];
  if (phones.length > 0) tagIds.push("tag-2");
  const existingConv = await prisma.conversation.findUnique({
    where: { id: conversationId },
  });
  if (existingConv) {
    await prisma.conversation.update({
      where: { id: conversationId },
      data: {
        snippet: displayText,
        lastMessageAt: msgTime,
        unreadCount: isSelf
          ? 0
          : nextUnreadCount({
              existingUnreadCount: existingConv.unreadCount,
              staffReadAt: existingConv.staffReadAt,
              previousLastMessageAt: existingConv.lastMessageAt,
              insertedCustomerMessageTimes: [msgTime],
            }),
        ...(isSelf ? { staffReadAt: msgTime } : {}),
        hasPhone: isGroup ? false : Boolean(customer.phone),
      },
    });
  } else {
    await prisma.conversation.create({
      data: {
        id: conversationId,
        channelId: "zalo-personal",
        customerId,
        assignedToName: "Sale Trực Tuyến",
        status: "OPEN",
        snippet: displayText,
        lastMessageAt: msgTime,
        unreadCount: isSelf ? 0 : 1,
        hasPhone: isGroup ? false : Boolean(customer.phone),
        hasOrder: false,
        isAiAgentActive: false,
      },
    });
    for (const tid of tagIds) {
      await prisma.conversationTag.upsert({
        where: { conversationId_tagId: { conversationId, tagId: tid } },
        create: { conversationId, tagId: tid },
        update: {},
      });
    }
  }

  // Tu tao don khi khach gui SDT (chi tin moi that — ham tu chan tin cu
  // qua moc thoi gian, de dong bo lich su khong sinh don oat).
  if (!isSelf && phones.length > 0 && orderCustomer) {
    const autoRes = await maybeCreateOrderFromPhone({
      customerId: orderCustomer.id,
      customerName: orderCustomer.name,
      phoneRaw: phones[0],
      conversationId,
      channelId: "zalo-personal",
      messageCreatedAt: msgTime,
      source: "zalo",
    });

    if (!autoRes.created && autoRes.reason) {
      if (autoRes.reason === "old-message") {
        const delayMin = Math.round((Date.now() - msgTime.getTime()) / 60000);
        console.log(`[auto-order] bo qua tin cu: khach ${orderCustomer.id}, gui luc ${msgTime.toISOString()}, xu ly luc ${new Date().toISOString()}, tre ${delayMin} phut`);
      } else {
        console.log(`[auto-order] khong tao don: khach ${orderCustomer.id}, ly do ${autoRes.reason}`);
      }
    }
  }

  return { conversationId, customerId, senderCustomerId, messageId: newMessage.id };
}
