import fs from "fs";
import path from "path";
import { Conversation, Customer, Message, MessageAttachment, TelecomCarrier } from "@/types";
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
  text?: string;
  attachments?: MessageAttachment[];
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
      fbProfileUrl: `https://www.facebook.com/search/people/?q=${encodeURIComponent(customerName || "Khách Hàng Facebook")}`,
      fbThreadUrl: undefined,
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
  const phones = extractPhonesFromText(event.text || "");
  if (phones.length > 0 && !customer.phone) {
    customer.phone = phones[0];
    customer.carrier = detectCarrier(phones[0]) as TelecomCarrier;
  }

  const parsedAddress = parseVietnameseAddress(event.text || "");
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

  const defaultText = event.text || (event.attachments && event.attachments.length > 0 ? (event.attachments[0].type === "STICKER" ? "[Nhãn dán]" : "[Hình ảnh]") : "Tin nhắn Facebook");

  const newMessage: Message = {
    id: event.messageId || `msg_${Date.now()}`,
    conversationId,
    senderType: "CUSTOMER",
    senderName: customer.name,
    content: defaultText,
    timestamp: formattedTime,
    attachments: event.attachments,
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
    const [conv] = store.conversations.splice(convIndex, 1);
    conv.snippet = defaultText;
    conv.lastMessageTime = formattedTime;
    conv.updatedAt = new Date().toISOString();
    conv.unreadCount = (conv.unreadCount || 0) + 1;
    conv.hasPhone = Boolean(customer.phone);
    conv.customerPhone = customer.phone;
    store.conversations.unshift(conv);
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
      snippet: defaultText,
      lastMessageTime: formattedTime,
      updatedAt: new Date().toISOString(),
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
 * Hỗ trợ bóc tách và hợp nhất 1 cuộc trò chuyện từ Meta Graph API vào Store
 */
function mergeRawConversationIntoStore(
  store: StoredFacebookData,
  page: { pageId: string; pageName: string },
  raw: any
) {
  const participants = raw.participants?.data || [];
  const customerPart = participants.find((p: any) => p.id !== page.pageId) || participants[0];

  const customerPsid = customerPart ? customerPart.id : raw.id;
  const legacyConvId = `fb_conv_${customerPsid}`;
  const newConvId = `fb_conv_${page.pageId}_${customerPsid}`;
  // Nếu đã có theo ID cũ thì tái sử dụng ID cũ, tránh duplicate
  const conversationId = store.conversations.some((c) => c.id === legacyConvId)
    ? legacyConvId
    : newConvId;

  const customerId = `fb_cust_${customerPsid}`;
  const customerName = customerPart?.name || "Khách Hàng Facebook";

  // Hộp thư Fanpage (Facebook Page Inbox Thread URL) và Tìm kiếm trang cá nhân
  const fbThreadUrl = raw.link ? `https://www.facebook.com${raw.link}` : undefined;
  const fbProfileUrl = `https://www.facebook.com/search/people/?q=${encodeURIComponent(customerName)}`;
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

    // Trích xuất toàn bộ file đính kèm, ảnh, video, sticker từ Meta Graph API
    const attachments: MessageAttachment[] = [];
    if (m.sticker) {
      attachments.push({
        id: `sticker_${msgId}`,
        type: "STICKER",
        url: m.sticker,
      });
    }

    if (m.attachments?.data && Array.isArray(m.attachments.data)) {
      for (const att of m.attachments.data) {
        if (att.image_data?.url || att.mime_type?.startsWith("image/")) {
          attachments.push({
            id: att.id || `att_${msgId}`,
            type: att.image_data?.render_as_sticker ? "STICKER" : "IMAGE",
            url: att.image_data?.url || att.file_url || "",
            previewUrl: att.image_data?.preview_url,
            name: att.name,
            size: att.size,
          });
        } else if (att.video_data?.url || att.mime_type?.startsWith("video/")) {
          attachments.push({
            id: att.id || `att_${msgId}`,
            type: "VIDEO",
            url: att.video_data?.url || att.file_url || "",
            name: att.name,
          });
        } else if (att.file_url) {
          attachments.push({
            id: att.id || `att_${msgId}`,
            type: "FILE",
            url: att.file_url,
            name: att.name || "Tệp đính kèm",
            size: att.size,
          });
        }
      }
    }

    let msgText = m.message || "";
    if (!msgText && attachments.length > 0) {
      const firstType = attachments[0].type;
      if (firstType === "STICKER") msgText = "[Nhãn dán]";
      else if (firstType === "IMAGE") msgText = "[Hình ảnh]";
      else if (firstType === "VIDEO") msgText = "[Video]";
      else msgText = "[Tệp đính kèm]";
    } else if (!msgText) {
      msgText = "Tin nhắn Facebook";
    }

    const formattedTime = new Intl.DateTimeFormat("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(m.created_time || Date.now()));

    const existingMsg = store.messages[conversationId]?.find((existing) => existing.id === msgId);
    if (existingMsg) {
      // Cập nhật attachments nếu trước đó chưa lưu
      if (attachments.length > 0 && (!existingMsg.attachments || existingMsg.attachments.length === 0)) {
        existingMsg.attachments = attachments;
      }
      if (existingMsg.content === "(Tệp hoặc hình ảnh đính kèm)" || existingMsg.content === "Tin nhắn Facebook") {
        existingMsg.content = msgText;
      }
    } else {
      const phones = !isFromPage ? extractPhonesFromText(msgText) : [];
      const addr = !isFromPage ? parseVietnameseAddress(msgText) : null;

      store.messages[conversationId].push({
        id: msgId,
        conversationId,
        senderType: isFromPage ? "AGENT" : "CUSTOMER",
        senderName: isFromPage ? page.pageName : store.customers[customerId].name,
        content: msgText,
        timestamp: formattedTime,
        attachments: attachments.length > 0 ? attachments : undefined,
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

  const rawTimeStr = raw.updated_time || new Date().toISOString();
  const dateObj = new Date(rawTimeStr);
  const now = new Date();
  const isToday =
    dateObj.getDate() === now.getDate() &&
    dateObj.getMonth() === now.getMonth() &&
    dateObj.getFullYear() === now.getFullYear();
  const isYesterday =
    new Date(now.getTime() - 86400000).getDate() === dateObj.getDate() &&
    dateObj.getMonth() === now.getMonth() &&
    dateObj.getFullYear() === now.getFullYear();

  const latestTime = isToday
    ? new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" }).format(dateObj)
    : isYesterday
    ? "Hôm qua"
    : new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit" }).format(dateObj);

  const existingConv = existingConvIdx >= 0 ? store.conversations[existingConvIdx] : null;

  // Quyết định số lượng tin chưa đọc:
  // Nếu cuộc hội thoại đã tồn tại và không có tin nhắn mới (snippet & time không đổi), giữ nguyên trạng thái đã đọc của người dùng
  let calculatedUnreadCount = raw.unread_count || 0;
  if (existingConv) {
    const isNewMessage =
      existingConv.snippet !== (raw.snippet || "") &&
      existingConv.updatedAt !== dateObj.toISOString();
    if (!isNewMessage) {
      // Giữ nguyên trạng thái đã đọc / chưa đọc người dùng đã thiết lập
      calculatedUnreadCount = existingConv.unreadCount;
    } else {
      // Có tin nhắn mới từ khách hàng
      calculatedUnreadCount = raw.unread_count > 0 ? raw.unread_count : (existingConv.unreadCount || 0) + 1;
    }
  }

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
    snippet: raw.snippet || store.messages[conversationId]?.slice(-1)[0]?.content || "Hội thoại Facebook",
    lastMessageTime: latestTime,
    updatedAt: dateObj.toISOString(),
    unreadCount: calculatedUnreadCount,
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

// Biến lưu promise đang chạy nhằm gom cụm (request coalescing / single-flight) tránh gọi trùng lặp
let inFlightSyncPromise: Promise<StoredFacebookData> | null = null;

/**
 * Đồng bộ siêu tốc các tin nhắn và hội thoại mới nhất (mặc định lấy 5 hội thoại/trang song song)
 * Tốc độ ~1 giây, dùng cho polling tự động định kỳ
 */
export async function fastSyncLatestConversations(limitPerSource = 5): Promise<StoredFacebookData> {
  if (inFlightSyncPromise) {
    return inFlightSyncPromise;
  }

  inFlightSyncPromise = (async () => {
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
      // Quét song song tất cả các Fanpage để đạt tốc độ tối đa (~1 giây)
      const results = await Promise.allSettled(
        pagesToSync.map(async (page) => {
          const rawConversations = await metaClient.getConversations(
            page.pageId,
            page.pageAccessToken,
            limitPerSource
          );
          return { page, rawConversations };
        })
      );

      for (const res of results) {
        if (res.status === "fulfilled" && res.value) {
          const { page, rawConversations } = res.value;
          for (const raw of rawConversations) {
            mergeRawConversationIntoStore(store, page, raw);
          }
        }
      }

      // Sắp xếp hội thoại có tin nhắn mới nhất lên đầu danh sách
      store.conversations.sort((a, b) => {
        const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        return timeB - timeA;
      });

      store.lastSyncedAt = new Date().toISOString();
      saveStoredFacebookData(store);
    } catch (err) {
      console.error("Lỗi fastSyncLatestConversations:", err);
    }

    return store;
  })().finally(() => {
    inFlightSyncPromise = null;
  });

  return inFlightSyncPromise;
}

/**
 * Đồng bộ toàn bộ hội thoại lịch sử từ tất cả Fanpage Facebook đã kết nối về hệ thống (song song)
 */
export async function syncConversationsFromMeta(maxConversationsPerSource = 60): Promise<StoredFacebookData> {
  if (inFlightSyncPromise) {
    return inFlightSyncPromise;
  }

  inFlightSyncPromise = (async () => {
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
      // Tải song song tất cả các trang
      const results = await Promise.allSettled(
        pagesToSync.map(async (page) => {
          const rawConversations = await metaClient.getConversations(
            page.pageId,
            page.pageAccessToken,
            maxConversationsPerSource
          );
          return { page, rawConversations };
        })
      );

      for (const res of results) {
        if (res.status === "fulfilled" && res.value) {
          const { page, rawConversations } = res.value;
          for (const raw of rawConversations) {
            mergeRawConversationIntoStore(store, page, raw);
          }
        }
      }

      // Luôn sắp xếp cuộc trò chuyện có tin nhắn mới nhất (hôm nay) lên đầu danh sách!
      store.conversations.sort((a, b) => {
        const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        return timeB - timeA;
      });

      store.lastSyncedAt = new Date().toISOString();
      saveStoredFacebookData(store);
    } catch (err) {
      console.error("Lỗi đồng bộ hội thoại từ Facebook Graph API:", err);
      throw err;
    }

    return store;
  })().finally(() => {
    inFlightSyncPromise = null;
  });

  return inFlightSyncPromise;
}

/**
 * Cập nhật trạng thái Đã đọc / Chưa đọc cho một cuộc trò chuyện
 */
export function setConversationReadStatus(
  conversationId: string,
  isRead: boolean,
  unreadCount = 1
): { success: boolean; conversation?: Conversation } {
  const store = getStoredFacebookData();
  const conv = store.conversations.find((c) => c.id === conversationId);
  if (!conv) {
    return { success: false };
  }

  conv.unreadCount = isRead ? 0 : Math.max(unreadCount, 1);
  saveStoredFacebookData(store);
  return { success: true, conversation: conv };
}

/**
 * Đánh dấu toàn bộ các cuộc hội thoại là Đã đọc
 */
export function markAllConversationsAsRead(channelId?: string): {
  success: boolean;
  count: number;
} {
  const store = getStoredFacebookData();
  let count = 0;
  for (const conv of store.conversations) {
    if (!channelId || channelId === "ALL" || conv.channelId === channelId) {
      if (conv.unreadCount > 0) {
        conv.unreadCount = 0;
        count++;
      }
    }
  }

  if (count > 0) {
    saveStoredFacebookData(store);
  }
  return { success: true, count };
}
