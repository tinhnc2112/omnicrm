import { create } from "zustand";
import {
  CarrierProvider,
  Channel,
  Conversation,
  Customer,
  Message,
  MessageAttachment,
  Order,
  OrderItem,
  OrderStatus,
  Product,
  QuickReply,
  Tag,
  Warehouse,
} from "@/types";
import { detectCarrier, extractPhonesFromText, parseVietnameseAddress } from "@/lib/vietnameseAddressParser";
import { fetchProfileViaExtension, batchGetGlobalIdsViaExtension } from "@/lib/extensionBridge";
import { isPureNumericPsid } from "@/lib/facebookUrlHelper";

export interface DraftOrderState {
  warehouseId: string;
  items: OrderItem[];
  isFreeShipping: boolean;
  isPaid: boolean;
  paymentMethod: "COD" | "BANK_TRANSFER";
  shippingFee: number;
  discount: number;
  assignedSale: string;
  internalNote: string;
  printNote: string;
  carrierProvider: CarrierProvider;
}

export const DEFAULT_TAGS: Tag[] = [
  { id: "tag-1", name: "Khách Mới", color: "#3b82f6", bgColor: "#eff6ff", textColor: "#1d4ed8" },
  { id: "tag-2", name: "Có SĐT", color: "#f59e0b", bgColor: "#fffbeb", textColor: "#b45309" },
  { id: "tag-3", name: "Đã tạo đơn", color: "#10b981", bgColor: "#ecfdf5", textColor: "#047857" },
  { id: "tag-4", name: "Đã gửi hàng", color: "#6366f1", bgColor: "#eef2ff", textColor: "#4338ca" },
];

interface CrmStore {
  // Global & Navigation
  channels: Channel[];
  selectedChannelId: string;
  setSelectedChannelId: (id: string) => void;
  isLoadingInitialData: boolean;
  hasLoadedInitialData: boolean;
  loadAllInitialData: (force?: boolean) => Promise<void>;

  // Channels Management
  fetchChannels: () => Promise<void>;
  updateChannelConfig: (channelId: string, defaultWarehouseId: string) => Promise<void>;
  toggleCombinedPages: (channelIds: string[]) => Promise<void>;

  // Conversations
  conversations: Conversation[];
  selectedConversationId: string;
  searchQuery: string;
  filterTagId: string | null;
  filterType: "ALL" | "UNREAD" | "HAS_PHONE" | "HAS_ORDER";
  setSearchQuery: (query: string) => void;
  setFilterTagId: (tagId: string | null) => void;
  setFilterType: (type: "ALL" | "UNREAD" | "HAS_PHONE" | "HAS_ORDER") => void;
  selectConversation: (id: string) => void;
  toggleConversationReadStatus: (id: string, targetStatus?: boolean) => void;
  markAllConversationsAsRead: (channelId?: string) => Promise<void>;
  toggleTagOnConversation: (conversationId: string, tagId: string) => void;
  toggleAiAgent: (conversationId: string) => void;

  // Facebook Live Real Data
  isSyncingFacebook: boolean;
  facebookConnectedPage: { id: string; name: string; avatar: string } | null;
  fetchRealFacebookConversations: (options?: { isBackgroundPoll?: boolean }) => Promise<void>;
  syncRealFacebookNow: () => Promise<{ success: boolean; count?: number; error?: string }>;

  // Messages
  messages: Record<string, Message[]>;
  sendMessage: (conversationId: string, content: string, attachments?: MessageAttachment[]) => void;
  toggleMessageReaction: (conversationId: string, messageId: string, emoji: string) => void;

  // Quick Replies (Mẫu trả lời nhanh gõ / như Pancake)
  quickReplies: QuickReply[];
  isQuickReplyAutoSend: boolean;
  setIsQuickReplyAutoSend: (val: boolean) => void;
  fetchQuickReplies: () => Promise<void>;
  addQuickReply: (reply: Omit<QuickReply, "id">) => Promise<void>;
  updateQuickReply: (reply: QuickReply) => Promise<void>;
  deleteQuickReply: (id: string) => Promise<void>;

  // Customers
  customers: Record<string, Customer>;
  updateCustomer: (id: string, updates: Partial<Customer>) => void;
  applyDetectedPhoneToCustomer: (customerId: string, phone: string) => void;
  applyDetectedAddressToCustomer: (
    customerId: string,
    parsed: { detail: string; ward: string; district: string; province: string; fullText: string }
  ) => void;
  resolveCustomerFacebookProfile: (params: {
    customerId: string;
    pageId?: string;
    threadId?: string;
    customerPsid?: string;
    customerName?: string;
  }) => Promise<string>;

  // Master Data (Warehouses & Products)
  tags: Tag[];
  warehouses: Warehouse[];
  products: Product[];
  fetchWarehouses: () => Promise<void>;
  createWarehouse: (data: Partial<Warehouse>) => Promise<Warehouse | null>;
  deleteWarehouse: (id: string) => Promise<boolean>;
  fetchProducts: () => Promise<void>;
  createProduct: (data: Partial<Product>) => Promise<Product | null>;
  deleteProduct: (id: string) => Promise<boolean>;

  // POS / Order Creation
  activeRightTab: "INFO" | "ORDER";
  setActiveRightTab: (tab: "INFO" | "ORDER") => void;
  draftOrder: DraftOrderState;
  setDraftField: <K extends keyof DraftOrderState>(field: K, value: DraftOrderState[K]) => void;
  addOrderItem: (product: Product, quantity?: number, variant?: any) => void;
  updateOrderItemQty: (index: number, quantity: number) => void;
  updateOrderItemPrice: (index: number, price: number) => void;
  updateOrderItem: (index: number, updates: Partial<OrderItem>) => void;
  removeOrderItem: (index: number) => void;
  resetDraftOrder: () => void;
  submitCreateOrder: (customerOverride?: Partial<Customer>) => Promise<Order | null>;

  // Orders Management
  orders: Order[];
  fetchOrders: () => Promise<void>;
  deleteOrder: (id: string) => Promise<boolean>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => void;
  updateOrderInfo: (orderId: string, updates: Partial<Order>) => Promise<void>;
  bulkUpdateOrdersStatus: (orderIds: string[], status: OrderStatus) => void;
  bulkPushToCarrier: (orderIds: string[], carrier: CarrierProvider) => void;
}

export const useCrmStore = create<CrmStore>((set, get) => ({
  channels: [],
  selectedChannelId: "ALL",
  setSelectedChannelId: (id) => set({ selectedChannelId: id }),
  isLoadingInitialData: false,
  hasLoadedInitialData: false,

  conversations: [],
  selectedConversationId: "",
  searchQuery: "",
  filterTagId: null,
  filterType: "ALL",
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setFilterTagId: (filterTagId) => set({ filterTagId }),
  setFilterType: (filterType) => set({ filterType }),

  selectConversation: (id) => {
    set((state) => ({
      selectedConversationId: id,
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, unreadCount: 0 } : c
      ),
    }));

    // Ghi nhận trạng thái đã đọc xuống server
    fetch("/api/facebook/conversations/read-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId: id, isRead: true }),
    }).catch(() => {});

    // Tự động phân giải UID & tải Avatar thật khi người dùng bấm xem cuộc hội thoại
    setTimeout(() => {
      const conv = get().conversations.find((c) => c.id === id);
      if (conv && conv.customerId) {
        const cust = get().customers[conv.customerId];
        const hasValidUid = cust?.fbGlobalUid || (conv.customerFbProfileUrl && !conv.customerFbProfileUrl.includes("search/people") && !isPureNumericPsid(conv.customerFbProfileUrl));
        if (!hasValidUid) {
          const threadMatch = conv.customerFbThreadUrl?.match(/\/inbox\/(\d+)/);
          const threadId = threadMatch ? threadMatch[1] : undefined;
          const pageId = conv.channelId ? conv.channelId.replace(/^fb_/, "") : "1268198526371807";
          if (threadId) {
            get().resolveCustomerFacebookProfile({
              customerId: conv.customerId,
              pageId,
              threadId,
              customerName: conv.customerName,
            }).catch(() => {});
          }
        }
      }
    }, 100);
  },

  toggleConversationReadStatus: (id, targetStatus) => {
    let isNowRead = false;
    set((state) => {
      const conv = state.conversations.find((c) => c.id === id);
      if (!conv) return state;
      isNowRead = typeof targetStatus === "boolean" ? targetStatus : conv.unreadCount > 0;
      return {
        conversations: state.conversations.map((c) =>
          c.id === id ? { ...c, unreadCount: isNowRead ? 0 : 1 } : c
        ),
      };
    });

    fetch("/api/facebook/conversations/read-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversationId: id,
        isRead: isNowRead,
        unreadCount: isNowRead ? 0 : 1,
      }),
    }).catch(() => {});
  },

  markAllConversationsAsRead: async (channelId) => {
    set((state) => ({
      conversations: state.conversations.map((c) =>
        !channelId || channelId === "ALL" || c.channelId === channelId
          ? { ...c, unreadCount: 0 }
          : c
      ),
    }));

    try {
      await fetch("/api/facebook/conversations/read-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "MARK_ALL_READ", channelId }),
      });
    } catch (e) {
      console.error("Lỗi đánh dấu tất cả đã đọc:", e);
    }
  },

  toggleTagOnConversation: (conversationId, tagId) => {
    set((state) => ({
      conversations: state.conversations.map((conv) => {
        if (conv.id !== conversationId) return conv;
        const exists = conv.tagIds.includes(tagId);
        const tagIds = exists
          ? conv.tagIds.filter((t) => t !== tagId)
          : [...conv.tagIds, tagId];
        return { ...conv, tagIds };
      }),
    }));
  },

  toggleAiAgent: (conversationId) => {
    set((state) => ({
      conversations: state.conversations.map((conv) =>
        conv.id === conversationId ? { ...conv, isAiActive: !conv.isAiActive } : conv
      ),
    }));
  },

  isSyncingFacebook: false,
  facebookConnectedPage: null,

  fetchRealFacebookConversations: async (options?: { isBackgroundPoll?: boolean }) => {
    if ((globalThis as any).__isFetchingFacebookConversations) return;
    (globalThis as any).__isFetchingFacebookConversations = true;

    try {
      const res = await fetch("/api/facebook/conversations?poll=true");
      const result = await res.json();
      if (result.success) {
        if (result.pageInfo) {
          set({ facebookConnectedPage: result.pageInfo });
        }
        const realData = result.data;
        if (realData && realData.conversations) {
          const currentActiveId = get().selectedConversationId;
          const safeConversations = realData.conversations.map((c: any) =>
            c.id === currentActiveId ? { ...c, unreadCount: 0 } : c
          );
          set((state) => ({
            conversations: safeConversations,
            selectedConversationId:
              state.selectedConversationId &&
              safeConversations.some((c: any) => c.id === state.selectedConversationId)
                ? state.selectedConversationId
                : safeConversations[0]?.id || "",
            customers: {
              ...realData.customers,
              ...state.customers,
            },
            messages: {
              ...state.messages,
              ...realData.messages,
            },
          }));

          // Quét nền UID & Avatar từ Extension chỉ khi không phải background polling định kỳ
          if (!options?.isBackgroundPoll) {
            setTimeout(async () => {
              try {
                const pageId = result.pageInfo?.id || "1268198526371807";
                const batchThreads = await batchGetGlobalIdsViaExtension({
                  pageId,
                  maxThreadCount: 60,
                  timeoutMs: 10000,
                });

                if (Array.isArray(batchThreads) && batchThreads.length > 0) {
                  const updates = batchThreads.map((bt) => ({
                    threadId: bt.threadId,
                    globalId: bt.globalId,
                  }));

                  // Lưu hàng loạt xuống server
                  fetch("/api/facebook/batch-save-profiles", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ updates }),
                  }).catch(() => {});

                  // Cập nhật ngay trên store
                  set((state) => {
                    const updatedConvs = state.conversations.map((c) => {
                      const match = batchThreads.find((bt) =>
                        c.customerFbThreadUrl?.includes(`/inbox/${bt.threadId}`)
                      );
                      if (match) {
                        return {
                          ...c,
                          customerFbProfileUrl: `https://facebook.com/${match.globalId}`,
                          customerAvatar: `https://graph.facebook.com/${match.globalId}/picture?type=normal`,
                        };
                      }
                      return c;
                    });

                    const updatedCusts = { ...state.customers };
                    for (const bt of batchThreads) {
                      for (const cid in updatedCusts) {
                        const cust = updatedCusts[cid];
                        if (cust.fbThreadUrl?.includes(`/inbox/${bt.threadId}`)) {
                          cust.fbGlobalUid = bt.globalId;
                          cust.fbProfileUrl = `https://facebook.com/${bt.globalId}`;
                          cust.avatar = `https://graph.facebook.com/${bt.globalId}/picture?type=normal`;
                        }
                      }
                    }

                    return {
                      conversations: updatedConvs,
                      customers: updatedCusts,
                    };
                  });
                }
              } catch (err) {
                // Ignore background batch error
              }
            }, 1500);
          }
        }
      }
    } catch (e) {
      console.error("Lỗi tải hội thoại Facebook:", e);
    } finally {
      (globalThis as any).__isFetchingFacebookConversations = false;
    }
  },

  syncRealFacebookNow: async () => {
    set({ isSyncingFacebook: true });
    try {
      const res = await fetch("/api/facebook/conversations", { method: "POST" });
      const data = await res.json();
      if (data.success) {
        await get().fetchRealFacebookConversations();
        return { success: true, count: data.count };
      } else {
        return { success: false, error: data.error || "Không thể đồng bộ từ Facebook" };
      }
    } catch (e: any) {
      return { success: false, error: e.message || "Lỗi kết nối máy chủ" };
    } finally {
      set({ isSyncingFacebook: false });
    }
  },

  messages: {},
  sendMessage: (conversationId, content, attachments) => {
    if (!content.trim() && (!attachments || attachments.length === 0)) return;

    const phones = extractPhonesFromText(content);
    const parsedAddress = parseVietnameseAddress(content);

    let snippetText = content.trim();
    if (!snippetText && attachments && attachments.length > 0) {
      const firstType = attachments[0].type;
      snippetText = firstType === "STICKER" ? "[Nhãn dán]" : (firstType === "IMAGE" ? "[Hình ảnh]" : "[Tệp đính kèm]");
    }

    const newMsg: Message = {
      id: `msg-${Date.now()}`,
      conversationId,
      senderType: "AGENT",
      senderName: "Sale",
      content: content.trim(),
      attachments: attachments && attachments.length > 0 ? attachments : undefined,
      timestamp: new Intl.DateTimeFormat("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date()),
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

    set((state) => {
      const existing = state.messages[conversationId] || [];
      const updatedConversations = state.conversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              snippet: snippetText,
              lastMessageTime: newMsg.timestamp,
              hasPhone: c.hasPhone || phones.length > 0,
              unreadCount: 0,
            }
          : c
      );

      return {
        messages: {
          ...state.messages,
          [conversationId]: [...existing, newMsg],
        },
        conversations: updatedConversations,
      };
    });

    if (conversationId.startsWith("fb_conv_")) {
      const currentConv = get().conversations.find((c) => c.id === conversationId);
      const cust = currentConv ? get().customers[currentConv.customerId] : null;
      const recipientPsid = cust?.fbUserPsid || conversationId.replace("fb_conv_", "");

      if (recipientPsid) {
        fetch("/api/facebook/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            recipientPsid,
            text: content.trim(),
            attachments: attachments && attachments.length > 0 ? attachments : undefined,
          }),
        }).catch((err) => console.error("Lỗi gửi tin nhắn trực tiếp đến Facebook:", err));
      }
    }
  },

  toggleMessageReaction: (conversationId, messageId, emoji) => {
    set((state) => {
      const convMsgs = state.messages[conversationId] || [];
      const updatedMsgs = convMsgs.map((m) => {
        if (m.id !== messageId) return m;

        const currentReactions = m.reactions || [];
        const existingIdx = currentReactions.findIndex((r) => r.emoji === emoji);

        let newReactions = [...currentReactions];
        if (existingIdx >= 0) {
          // Gỡ reaction nếu đã thả emoji này
          newReactions = newReactions.filter((r) => r.emoji !== emoji);
        } else {
          // Thêm reaction mới
          newReactions.push({ emoji, count: 1, users: ["Bạn"] });
        }

        return {
          ...m,
          reactions: newReactions.length > 0 ? newReactions : undefined,
        };
      });

      return {
        messages: {
          ...state.messages,
          [conversationId]: updatedMsgs,
        },
      };
    });
  },

  quickReplies: [],
  isQuickReplyAutoSend: false,
  setIsQuickReplyAutoSend: (isQuickReplyAutoSend) => set({ isQuickReplyAutoSend }),
  fetchQuickReplies: async () => {
    try {
      const res = await fetch("/api/quick-replies");
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        set({ quickReplies: data.data });
      }
    } catch (e) {
      console.error("Lỗi tải mẫu trả lời nhanh:", e);
    }
  },
  addQuickReply: async (reply) => {
    try {
      const res = await fetch("/api/quick-replies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ADD", reply }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        set({ quickReplies: data.data });
      }
    } catch (e) {
      console.error("Lỗi thêm mẫu trả lời nhanh:", e);
    }
  },
  updateQuickReply: async (reply) => {
    try {
      const res = await fetch("/api/quick-replies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "UPDATE", reply }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        set({ quickReplies: data.data });
      }
    } catch (e) {
      console.error("Lỗi sửa mẫu trả lời nhanh:", e);
    }
  },
  deleteQuickReply: async (id) => {
    try {
      const res = await fetch("/api/quick-replies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DELETE", id }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        set({ quickReplies: data.data });
      }
    } catch (e) {
      console.error("Lỗi xóa mẫu trả lời nhanh:", e);
    }
  },

  customers: {},
  updateCustomer: (id, updates) => {
    set((state) => {
      const existing = state.customers[id] || {
        id,
        name: "Khách hàng Facebook",
        phone: "",
        carrier: "Khác",
        avatar: "",
        province: "",
        district: "",
        ward: "",
        detailAddress: "",
        fullAddress: "",
        totalOrders: 0,
        totalSpent: 0,
        returnRate: 0,
        isBlacklisted: false,
      };
      return {
        customers: {
          ...state.customers,
          [id]: { ...existing, ...updates },
        },
      };
    });

    // Lưu bền vững xuống server (real_messages_store.json)
    fetch("/api/customers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, updates }),
    }).catch((err) => console.error("Lỗi cập nhật customer:", err));
  },

  applyDetectedPhoneToCustomer: (customerId, phone) => {
    const carrier = detectCarrier(phone);
    set((state) => {
      const customer = state.customers[customerId];
      if (!customer) return state;
      return {
        customers: {
          ...state.customers,
          [customerId]: {
            ...customer,
            phone,
            carrier,
          },
        },
      };
    });
  },

  applyDetectedAddressToCustomer: (customerId, parsed) => {
    set((state) => {
      const customer = state.customers[customerId];
      if (!customer) return state;
      return {
        customers: {
          ...state.customers,
          [customerId]: {
            ...customer,
            province: parsed.province,
            district: parsed.district,
            ward: parsed.ward,
            detailAddress: parsed.detail,
            fullAddress: parsed.fullText,
          },
        },
      };
    });
  },

  resolveCustomerFacebookProfile: async (params) => {
    try {
      const currentCust = params.customerId ? get().customers[params.customerId] : null;
      if (
        currentCust?.fbProfileUrl &&
        !currentCust.fbProfileUrl.includes("search/people") &&
        !isPureNumericPsid(currentCust.fbProfileUrl)
      ) {
        return currentCust.fbProfileUrl;
      }

      const pageId = params.pageId || "1268198526371807";
      let threadId = params.threadId;

      if (!threadId && currentCust?.fbThreadUrl) {
        const m = currentCust.fbThreadUrl.match(/\/inbox\/(\d+)/);
        if (m) threadId = m[1];
      }
      if (!threadId && params.customerId) {
        const conv = get().conversations.find((c) => c.customerId === params.customerId);
        if (conv?.customerFbThreadUrl) {
          const m = conv.customerFbThreadUrl.match(/\/inbox\/(\d+)/);
          if (m) threadId = m[1];
        }
      }

      // 1. Ưu tiên gọi qua FB CRM Extension (Pancake Bridge)
      if (threadId) {
        try {
          const extRes = await fetchProfileViaExtension({
            pageId,
            threadId,
            customerName: params.customerName || currentCust?.name,
            timeoutMs: 12000,
          });

          if (extRes.success && extRes.profileUrl) {
            const avatarUrl = extRes.globalUid
              ? `https://graph.facebook.com/${extRes.globalUid}/picture?type=normal`
              : undefined;

            set((state) => {
              const cust = state.customers[params.customerId];
              if (cust) {
                cust.fbProfileUrl = extRes.profileUrl;
                if (extRes.globalUid) cust.fbGlobalUid = extRes.globalUid;
                if (avatarUrl) cust.avatar = avatarUrl;
              }
              const convs = state.conversations.map((c) =>
                c.customerId === params.customerId
                  ? {
                      ...c,
                      customerFbProfileUrl: extRes.profileUrl,
                      customerAvatar: avatarUrl || c.customerAvatar,
                    }
                  : c
              );
              return {
                customers: { ...state.customers },
                conversations: convs,
              };
            });

            // Lưu bất đồng bộ xuống server disk
            fetch("/api/facebook/resolve-profile", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                customerId: params.customerId,
                directProfileUrl: extRes.profileUrl,
                globalUid: extRes.globalUid,
              }),
            }).catch(() => {});

            return extRes.profileUrl;
          }
        } catch (extErr) {
          console.warn("fetchProfileViaExtension error:", extErr);
        }
      }

      // 2. Thử gọi backend server
      const res = await fetch("/api/facebook/resolve-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...params,
          pageId,
          threadId,
        }),
      });
      const data = await res.json();
      if (data.ok && data.profileUrl && !data.profileUrl.includes("search/people")) {
        set((state) => {
          const cust = state.customers[params.customerId];
          if (cust) {
            cust.fbProfileUrl = data.profileUrl;
            if (data.globalUid) cust.fbGlobalUid = data.globalUid;
          }
          const convs = state.conversations.map((c) =>
            c.customerId === params.customerId
              ? { ...c, customerFbProfileUrl: data.profileUrl }
              : c
          );
          return {
            customers: { ...state.customers },
            conversations: convs,
          };
        });
        return data.profileUrl as string;
      }

      // 3. Nếu chưa giải mã được nhưng khách có Global UID lưu trước đó
      if (currentCust?.fbGlobalUid) {
        return `https://facebook.com/${currentCust.fbGlobalUid}`;
      }

      // 4. Fallback cuối cùng: Mở cuộc hội thoại trên Hộp thư Fanpage
      if (threadId) {
        return `https://www.facebook.com/${pageId}/inbox/${threadId}/?section=messages`;
      }
    } catch (e) {
      console.error("resolveCustomerFacebookProfile error:", e);
    }
    const pageId = params.pageId || "1268198526371807";
    return `https://www.facebook.com/${pageId}/inbox/`;
  },

  tags: DEFAULT_TAGS,
  warehouses: [],
  products: [],
  orders: [],

  fetchWarehouses: async () => {
    try {
      const res = await fetch("/api/warehouses");
      const json = await res.json();
      if (json.success) set({ warehouses: json.data });
    } catch (e) {
      console.error("Lỗi tải kho hàng:", e);
    }
  },

  createWarehouse: async (data) => {
    try {
      const res = await fetch("/api/warehouses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const json = await res.json();
      if (json.success) {
        await get().fetchWarehouses();
        return json.data;
      }
    } catch (e) {
      console.error("Lỗi tạo kho hàng:", e);
    }
    return null;
  },

  deleteWarehouse: async (id) => {
    try {
      const res = await fetch(`/api/warehouses?id=${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        await get().fetchWarehouses();
        return true;
      }
    } catch (e) {
      console.error("Lỗi xóa kho hàng:", e);
    }
    return false;
  },

  fetchProducts: async () => {
    try {
      const res = await fetch("/api/products");
      const json = await res.json();
      if (json.success) set({ products: json.data });
    } catch (e) {
      console.error("Lỗi tải sản phẩm:", e);
    }
  },

  createProduct: async (data) => {
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const json = await res.json();
      if (json.success) {
        await get().fetchProducts();
        return json.data;
      }
    } catch (e) {
      console.error("Lỗi tạo sản phẩm:", e);
    }
    return null;
  },

  deleteProduct: async (id) => {
    try {
      const res = await fetch(`/api/products?id=${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        await get().fetchProducts();
        return true;
      }
    } catch (e) {
      console.error("Lỗi xóa sản phẩm:", e);
    }
    return false;
  },

  fetchOrders: async () => {
    try {
      const res = await fetch("/api/orders");
      const json = await res.json();
      if (json.success) set({ orders: json.data });
    } catch (e) {
      console.error("Lỗi tải đơn hàng:", e);
    }
  },

  deleteOrder: async (id) => {
    try {
      const res = await fetch(`/api/orders?id=${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        await get().fetchOrders();
        return true;
      }
    } catch (e) {
      console.error("Lỗi xóa đơn hàng:", e);
    }
    return false;
  },

  fetchChannels: async () => {
    try {
      const res = await fetch("/api/channels");
      const json = await res.json();
      if (json.success) set({ channels: json.data });
    } catch (e) {
      console.error("Lỗi tải kênh:", e);
    }
  },

  updateChannelConfig: async (channelId, defaultWarehouseId) => {
    try {
      await fetch("/api/channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "UPDATE_CONFIG", channelId, defaultWarehouseId }),
      });
      await get().fetchChannels();
    } catch (e) {
      console.error("Lỗi cập nhật cấu hình kênh:", e);
    }
  },

  toggleCombinedPages: async (channelIds) => {
    try {
      await fetch("/api/channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "TOGGLE_COMBINED", channelIds }),
      });
      await get().fetchChannels();
    } catch (e) {
      console.error("Lỗi gộp trang:", e);
    }
  },

  loadAllInitialData: async (force = false) => {
    // Nếu đã tải dữ liệu rồi và không ép buộc làm mới -> Chuyển tab lập tức (0ms delay)
    if (!force && get().hasLoadedInitialData) {
      return;
    }

    set({ isLoadingInitialData: true });
    try {
      await Promise.allSettled([
        get().fetchChannels(),
        get().fetchWarehouses(),
        get().fetchProducts(),
        get().fetchOrders(),
        get().fetchRealFacebookConversations(),
        get().fetchQuickReplies(),
      ]);
      set({ hasLoadedInitialData: true });
    } finally {
      set({ isLoadingInitialData: false });
    }
  },

  activeRightTab: "INFO",
  setActiveRightTab: (activeRightTab) => set({ activeRightTab }),

  draftOrder: {
    warehouseId: "",
    items: [],
    isFreeShipping: false,
    isPaid: false,
    paymentMethod: "COD",
    shippingFee: 0,
    discount: 0,
    assignedSale: "Sale Trực Tuyến",
    internalNote: "",
    printNote: "Cho khách kiểm hàng",
    carrierProvider: "GHN",
  },

  setDraftField: (field, value) => {
    set((state) => ({
      draftOrder: {
        ...state.draftOrder,
        [field]: value,
      },
    }));
  },

  addOrderItem: (product, quantity = 1, variant?: any) => {
    set((state) => {
      const targetId = variant ? `${product.id}_${variant.id}` : product.id;
      const targetSku = variant ? variant.sku : product.sku;
      const targetName = variant ? `${product.name} (${variant.name})` : product.name;
      const unitPrice = variant ? Number(variant.price) || 0 : product.basePrice || 0;

      const existingIdx = state.draftOrder.items.findIndex(
        (it) => it.productId === targetId || (it.productId === product.id && it.sku === targetSku)
      );
      let newItems = [...state.draftOrder.items];

      if (existingIdx >= 0) {
        const item = newItems[existingIdx];
        const newQty = item.quantity + quantity;
        newItems[existingIdx] = {
          ...item,
          quantity: newQty,
          totalPrice: newQty * item.unitPrice,
        };
      } else {
        newItems.push({
          id: `item-${Date.now()}`,
          productId: targetId,
          productName: targetName,
          sku: targetSku,
          quantity,
          unitPrice,
          totalPrice: quantity * unitPrice,
        });
      }

      return {
        draftOrder: {
          ...state.draftOrder,
          items: newItems,
        },
      };
    });
  },

  updateOrderItemQty: (index, quantity) => {
    set((state) => {
      if (quantity <= 0) {
        return {
          draftOrder: {
            ...state.draftOrder,
            items: state.draftOrder.items.filter((_, i) => i !== index),
          },
        };
      }
      const items = [...state.draftOrder.items];
      const target = items[index];
      if (target) {
        items[index] = {
          ...target,
          quantity,
          totalPrice: quantity * target.unitPrice,
        };
      }
      return {
        draftOrder: { ...state.draftOrder, items },
      };
    });
  },

  updateOrderItemPrice: (index, price) => {
    set((state) => {
      const items = [...state.draftOrder.items];
      const target = items[index];
      if (target) {
        const safePrice = Math.max(0, price);
        items[index] = {
          ...target,
          unitPrice: safePrice,
          totalPrice: safePrice * target.quantity,
        };
      }
      return {
        draftOrder: { ...state.draftOrder, items },
      };
    });
  },

  updateOrderItem: (index, updates) => {
    set((state) => {
      const items = [...state.draftOrder.items];
      const target = items[index];
      if (target) {
        const updated = { ...target, ...updates };
        if (updates.quantity !== undefined || updates.unitPrice !== undefined) {
          updated.totalPrice = updated.quantity * updated.unitPrice;
        }
        items[index] = updated;
      }
      return {
        draftOrder: { ...state.draftOrder, items },
      };
    });
  },

  removeOrderItem: (index) => {
    set((state) => ({
      draftOrder: {
        ...state.draftOrder,
        items: state.draftOrder.items.filter((_, i) => i !== index),
      },
    }));
  },

  resetDraftOrder: () => {
    set({
      draftOrder: {
        warehouseId: "",
        items: [],
        isFreeShipping: false,
        isPaid: false,
        paymentMethod: "COD",
        shippingFee: 0,
        discount: 0,
        assignedSale: "Sale Trực Tuyến",
        internalNote: "",
        printNote: "Cho khách kiểm hàng",
        carrierProvider: "GHN",
      },
    });
  },

  submitCreateOrder: async (customerOverride?: Partial<Customer>) => {
    const state = get();
    const activeConv =
      state.conversations.find((c) => c.id === state.selectedConversationId) ||
      state.conversations[0];

    const baseCustomer =
      (activeConv ? state.customers[activeConv.customerId] : null) || {
        id: activeConv?.customerId || `cust_${Date.now()}`,
        name: activeConv?.customerName || "Khách Hàng Facebook",
        phone: activeConv?.customerPhone || "",
        detailAddress: "",
        fullAddress: "",
      };

    const customer = customerOverride
      ? { ...baseCustomer, ...customerOverride }
      : baseCustomer;

    if (state.draftOrder.items.length === 0) {
      alert("Vui lòng chọn ít nhất 1 sản phẩm vào đơn hàng!");
      return null;
    }

    try {
      const pageId = activeConv?.channelId ? activeConv.channelId.replace(/^fb_/, "") : "";
      const pageName = activeConv?.channelName || "Fanpage Facebook";

      const payload = {
        channelId: activeConv?.channelId || (pageId ? `fb_${pageId}` : "fb_connected_page"),
        channelName: pageName,
        pageId,
        pageName,
        customerId: customer.id || (activeConv ? activeConv.customerId : `cust_${Date.now()}`),
        customerName: customer.name || (activeConv ? activeConv.customerName : "Khách Hàng Facebook"),
        customerPhone: customer.phone || (activeConv ? activeConv.customerPhone : ""),
        customerAddress: customer.fullAddress || customer.detailAddress || "",
        items: state.draftOrder.items,
        shippingFee: state.draftOrder.isFreeShipping ? 0 : state.draftOrder.shippingFee,
        discount: state.draftOrder.discount,
        carrierProvider: state.draftOrder.carrierProvider,
        warehouseId: state.draftOrder.warehouseId,
        internalNote: state.draftOrder.internalNote,
        printNote: state.draftOrder.printNote,
        paymentMethod: state.draftOrder.paymentMethod,
      };

      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (json.success && json.data) {
        const newOrder = json.data;
        set((prev) => ({
          orders: [newOrder, ...prev.orders],
          conversations: prev.conversations.map((c) =>
            activeConv && c.id === activeConv.id ? { ...c, hasOrder: true } : c
          ),
        }));
        get().resetDraftOrder();
        return newOrder;
      } else {
        alert(json.error || "Không thể tạo đơn hàng");
      }
    } catch (e: any) {
      alert("Lỗi kết nối khi tạo đơn: " + e.message);
    }
    return null;
  },

  updateOrderStatus: (orderId, status) => {
    fetch("/api/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderIds: [orderId], status }),
    }).catch(console.error);

    set((state) => ({
      orders: state.orders.map((o) => (o.id === orderId ? { ...o, status } : o)),
    }));
  },

  updateOrderInfo: async (orderId, updates) => {
    try {
      await fetch("/api/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, ...updates }),
      });
      set((state) => ({
        orders: state.orders.map((o) =>
          o.id === orderId ? { ...o, ...updates, updatedAt: new Date().toISOString() } : o
        ),
      }));
    } catch (e) {
      console.error("Lỗi cập nhật đơn hàng:", e);
    }
  },

  bulkUpdateOrdersStatus: (orderIds, status) => {
    fetch("/api/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderIds, status }),
    }).catch(console.error);

    set((state) => ({
      orders: state.orders.map((o) => (orderIds.includes(o.id) ? { ...o, status } : o)),
    }));
  },

  bulkPushToCarrier: (orderIds, carrier) => {
    fetch("/api/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderIds, carrier, status: "SHIPPED" }),
    }).catch(console.error);

    set((state) => ({
      orders: state.orders.map((o) =>
        orderIds.includes(o.id) ? { ...o, status: "SHIPPED", carrierProvider: carrier } : o
      ),
    }));
  },
}));
