import fs from "fs";
import path from "path";
import { Conversation, Customer, Message, TelecomCarrier } from "@/types";
import { detectCarrier, extractPhonesFromText, parseVietnameseAddress } from "./vietnameseAddressParser";
import { metaClient } from "./metaFacebookClient";
import { getFbWebhookConfig, getAllConnectedPages } from "./webhookConfig";

export interface StoredFacebookData {
  conversations: Conversation[];
  customers: Record<string, Customer>;
  messages: Record<string, Message[]>;
  lastSyncedAt?: string;
}

const STORE_PATH = path.join(process.cwd(), "real_messages_store.json");

export function getStoredFacebookData(): StoredFacebookData {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const data = fs.readFileSync(STORE_PATH, "utf-8");
      return JSON.parse(data);
    }
  } catch (e) {
    console.error("Lỗi đọc real_messages_store.json:", e);
  }

  return {
    conversations: [],
    customers: {},
    messages: {},
  };
}

export function saveStoredFacebookData(data: StoredFacebookData) {
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2), "utf-8");
  } catch (e) {
    console.error("Lỗi ghi real_messages_store.json:", e);
  }
}

/**
 * Xử lý khi có tin nhắn Webhook gửi đến từ Facebook
 */
export async function handleIncomingWebhookMessage(event: {
  pageId: string;
  senderPsid: string;
  recipientId: string;
  messageId: string;
  text: string;
  timestamp: number;
}) {
  const store = getStoredFacebookData();
  const config = getFbWebhookConfig();

  const conversationId = `fb_conv_${event.senderPsid}`;
  const customerId = `fb_cust_${event.senderPsid}`;

  // 1. Kiểm tra / Khởi tạo Customer
  let customer = store.customers[customerId];
  if (!customer) {
    let customerName = `Khách Facebook (${event.senderPsid.slice(-4)})`;
    let customerAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(customerName)}&background=0284c7&color=ffffff&size=128&bold=true`;

    if (config.pageAccessToken) {
      try {
        const profile = await metaClient.getUserProfile(event.senderPsid, config.pageAccessToken);
        if (profile?.name) {
          customerName = profile.name;
          customerAvatar = profile.profile_pic || `https://ui-avatars.com/api/?name=${encodeURIComponent(customerName)}&background=0284c7&color=ffffff&size=128&bold=true`;
        }
      } catch (e) {
        // Facebook fallback
      }
    }

    customer = {
      id: customerId,
      name: customerName,
      phone: "",
      carrier: "Khác",
      avatar: customerAvatar,
      fbUserPsid: event.senderPsid,
      fbProfileUrl: `https://www.facebook.com/${event.senderPsid}`,
      province: "",
      district: "",
      ward: "",
      detailAddress: "",
      fullAddress: "",
      totalOrders: 0,
      totalSpent: 0,
      returnRate: 0,
      isBlacklisted: false,
      notes: "Tin nhắn thật từ Facebook Messenger",
    };
  }

  // Bóc tách SĐT & Địa chỉ tự động
  const phones = extractPhonesFromText(event.text);
  if (phones.length > 0 && !customer.phone) {
    customer.phone = phones[0];
    customer.carrier = detectCarrier(phones[0]) as TelecomCarrier;
  }

  const parsedAddress = parseVietnameseAddress(event.text);
  if (parsedAddress && !customer.province) {
    customer.province = parsedAddress.province;
    customer.district = parsedAddress.district;
    customer.ward = parsedAddress.ward;
    customer.detailAddress = parsedAddress.detail;
    customer.fullAddress = parsedAddress.fullText;
  }

  store.customers[customerId] = customer;

  // 2. Tạo tin nhắn mới
  const formattedTime = new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(event.timestamp || Date.now()));

  const newMessage: Message = {
    id: event.messageId || `msg_${Date.now()}`,
    conversationId,
    senderType: "CUSTOMER",
    senderName: customer.name,
    content: event.text,
    timestamp: formattedTime,
    detectedPhones: phones.length > 0 ? phones : undefined,
    detectedAddress: parsedAddress
      ? {
          original: parsedAddress.original,
          parsed: {
            detail: parsedAddress.detail,
            ward: parsedAddress.ward,
            district: parsedAddress.district,
            province: parsedAddress.province,
          },
          fullText: parsedAddress.fullText,
        }
      : undefined,
  };

  if (!store.messages[conversationId]) {
    store.messages[conversationId] = [];
  }
  const exists = store.messages[conversationId].some((m) => m.id === newMessage.id);
  if (!exists) {
    store.messages[conversationId].push(newMessage);
  }

  // 3. Cập nhật hoặc tạo mới Hội thoại
  const convIndex = store.conversations.findIndex((c) => c.id === conversationId);
  const tagIds = ["tag-1"]; // Mặc định tag "Khách Mới"
  if (phones.length > 0) tagIds.push("tag-2");

  if (convIndex >= 0) {
    store.conversations[convIndex].snippet = event.text;
    store.conversations[convIndex].lastMessageTime = formattedTime;
    store.conversations[convIndex].unreadCount = (store.conversations[convIndex].unreadCount || 0) + 1;
    store.conversations[convIndex].hasPhone = Boolean(customer.phone);
    store.conversations[convIndex].customerPhone = customer.phone;
  } else {
    store.conversations.unshift({
      id: conversationId,
      channelId: "fb-connected-page",
      channelName: config.pageName || "Fanpage Facebook",
      platform: "FACEBOOK",
      customerId,
      customerName: customer.name,
      customerAvatar: customer.avatar,
      customerPhone: customer.phone,
      assignedTo: "Sale Trực Tuyến",
      status: "OPEN",
      snippet: event.text,
      lastMessageTime: formattedTime,
      unreadCount: 1,
      hasPhone: Boolean(customer.phone),
      hasOrder: false,
      tagIds,
      isAiActive: false,
    });
  }

  saveStoredFacebookData(store);
  return { conversationId, customerId, messageId: newMessage.id };
}

/**
 * Đồng bộ toàn bộ hội thoại lịch sử từ tất cả Fanpage Facebook đã kết nối về hệ thống
 */
export async function syncConversationsFromMeta(): Promise<StoredFacebookData> {
  const config = getFbWebhookConfig();
  const store = getStoredFacebookData();

  const allPages = getAllConnectedPages().filter((p) => p.isActive && p.pageAccessToken && p.pageId);
  const pagesToSync =
    allPages.length > 0
      ? allPages
      : config.pageAccessToken && config.pageId
      ? [
          {
            pageId: config.pageId,
            pageName: config.pageName || "Fanpage Facebook",
            pageAccessToken: config.pageAccessToken,
            pageAvatar: config.pageAvatar || "",
            isActive: true,
          },
        ]
      : [];

  if (pagesToSync.length === 0) {
    return store;
  }

  try {
    for (const page of pagesToSync) {
      // Lấy tối đa 250 hội thoại thực tế, mỗi hội thoại lấy tới 100 tin nhắn
      const rawConversations = await metaClient.getConversations(
        page.pageId,
        page.pageAccessToken,
        250
      );

      for (const raw of rawConversations) {
        const participants = raw.participants?.data || [];
        const customerPart = participants.find((p) => p.id !== page.pageId) || participants[0];

        const customerPsid = customerPart ? customerPart.id : raw.id;
        const legacyConvId = `fb_conv_${customerPsid}`;
        const newConvId = `fb_conv_${page.pageId}_${customerPsid}`;
        // Nếu đã có theo ID cũ thì tái sử dụng ID cũ, tránh duplicate
        const conversationId = store.conversations.some((c) => c.id === legacyConvId)
          ? legacyConvId
          : newConvId;

        const customerId = `fb_cust_${customerPsid}`;
        const customerName = customerPart?.name || "Khách Hàng Facebook";

        // Trích xuất Facebook ID từ link inbox Facebook hoặc dùng PSID
        const linkMatch = raw.link ? raw.link.match(/\/inbox\/(\d+)/) : null;
        const customerFbId = linkMatch ? linkMatch[1] : customerPsid;
        const fbProfileUrl = `https://www.facebook.com/${customerFbId}`;
        const fbThreadUrl = raw.link ? `https://www.facebook.com${raw.link}` : undefined;

        const cleanAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(customerName)}&background=0284c7&color=ffffff&size=128&bold=true`;

        // Khởi tạo hoặc cập nhật Khách hàng
        if (!store.customers[customerId]) {
          store.customers[customerId] = {
            id: customerId,
            name: customerName,
            phone: "",
            carrier: "Khác",
            avatar: cleanAvatar,
            fbUserPsid: customerPsid,
            fbProfileUrl,
            fbThreadUrl,
            province: "",
            district: "",
            ward: "",
            detailAddress: "",
            fullAddress: "",
            totalOrders: 0,
            totalSpent: 0,
            returnRate: 0,
            isBlacklisted: false,
            notes: `Đồng bộ từ ${page.pageName}`,
          };
        } else {
          if (customerPart?.name && store.customers[customerId].name === "Khách Hàng Facebook") {
            store.customers[customerId].name = customerPart.name;
          }
          if (!store.customers[customerId].avatar || store.customers[customerId].avatar.includes("graph.facebook.com")) {
            store.customers[customerId].avatar = cleanAvatar;
          }
          store.customers[customerId].fbProfileUrl = fbProfileUrl;
          store.customers[customerId].fbThreadUrl = fbThreadUrl;
        }

        // Xử lý các tin nhắn bên trong cuộc hội thoại
        const rawMsgs = raw.messages?.data || [];
        if (!store.messages[conversationId]) {
          store.messages[conversationId] = [];
        }

        const sortedMsgs = [...rawMsgs].reverse();
        for (const m of sortedMsgs) {
          const isFromPage = m.from?.id === page.pageId;
          const msgId = m.id;
          const msgText = m.message || (m.attachments ? "(Tệp hoặc hình ảnh đính kèm)" : "Tin nhắn Facebook");

          const formattedTime = new Intl.DateTimeFormat("vi-VN", {
            hour: "2-digit",
            minute: "2-digit",
          }).format(new Date(m.created_time || Date.now()));

          if (!store.messages[conversationId].some((existing) => existing.id === msgId)) {
            const phones = !isFromPage ? extractPhonesFromText(msgText) : [];
            const addr = !isFromPage ? parseVietnameseAddress(msgText) : null;

            store.messages[conversationId].push({
              id: msgId,
              conversationId,
              senderType: isFromPage ? "AGENT" : "CUSTOMER",
              senderName: isFromPage ? page.pageName : store.customers[customerId].name,
              content: msgText,
              timestamp: formattedTime,
              detectedPhones: phones.length > 0 ? phones : undefined,
              detectedAddress: addr
                ? {
                    original: addr.original,
                    parsed: {
                      detail: addr.detail,
                      ward: addr.ward,
                      district: addr.district,
                      province: addr.province,
                    },
                    fullText: addr.fullText,
                  }
                : undefined,
            });

            // Tự động bóc tách SĐT/Địa chỉ nếu khách gửi
            if (!isFromPage && msgText) {
              if (phones.length > 0 && !store.customers[customerId].phone) {
                store.customers[customerId].phone = phones[0];
                store.customers[customerId].carrier = detectCarrier(phones[0]) as TelecomCarrier;
              }
              if (addr && !store.customers[customerId].province) {
                store.customers[customerId].province = addr.province;
                store.customers[customerId].district = addr.district;
                store.customers[customerId].ward = addr.ward;
                store.customers[customerId].detailAddress = addr.detail;
                store.customers[customerId].fullAddress = addr.fullText;
              }
            }
          }
        }

        // Cập nhật cuộc hội thoại
        const hasPhone = Boolean(store.customers[customerId].phone);
        const existingConvIdx = store.conversations.findIndex((c) => c.id === conversationId);

        const latestTime = raw.updated_time
          ? new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" }).format(
              new Date(raw.updated_time)
            )
          : "Vừa xong";

        const convObj: Conversation = {
          id: conversationId,
          channelId: `fb_${page.pageId}`,
          channelName: page.pageName,
          platform: "FACEBOOK",
          customerId,
          customerName: store.customers[customerId].name,
          customerAvatar: store.customers[customerId].avatar,
          customerPhone: store.customers[customerId].phone,
          customerFbProfileUrl: fbProfileUrl,
          customerFbThreadUrl: fbThreadUrl,
          assignedTo: "Sale Trực Tuyến",
          status: "OPEN",
          snippet: raw.snippet || store.messages[conversationId].slice(-1)[0]?.content || "Hội thoại Facebook",
          lastMessageTime: latestTime,
          unreadCount: raw.unread_count || 0,
          tagIds: hasPhone ? ["tag-1", "tag-2"] : ["tag-1"],
          isAiActive: false,
          hasPhone,
          hasOrder: false,
        };

        if (existingConvIdx >= 0) {
          store.conversations[existingConvIdx] = convObj;
        } else {
          store.conversations.push(convObj);
        }
      }
    }

    store.lastSyncedAt = new Date().toISOString();
    saveStoredFacebookData(store);
  } catch (err) {
    console.error("Lỗi đồng bộ hội thoại từ Facebook Graph API:", err);
    throw err;
  }

  return store;
}
