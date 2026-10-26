import { create } from "zustand";
import {
  CarrierProvider,
  Channel,
  Conversation,
  Customer,
  Message,
  Order,
  OrderItem,
  OrderStatus,
  Product,
  Tag,
  Warehouse,
} from "@/types";
import {
  MOCK_CHANNELS,
  MOCK_CONVERSATIONS,
  MOCK_CUSTOMERS,
  MOCK_MESSAGES,
  MOCK_ORDERS,
  MOCK_PRODUCTS,
  MOCK_TAGS,
  MOCK_WAREHOUSES,
} from "@/lib/mockData";
import { detectCarrier, extractPhonesFromText, parseVietnameseAddress } from "@/lib/vietnameseAddressParser";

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

interface CrmStore {
  // Global & Navigation
  channels: Channel[];
  selectedChannelId: string; // 'ALL' or channelId
  setSelectedChannelId: (id: string) => void;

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
  toggleTagOnConversation: (conversationId: string, tagId: string) => void;
  toggleAiAgent: (conversationId: string) => void;

  // Messages
  messages: Record<string, Message[]>;
  sendMessage: (conversationId: string, content: string) => void;

  // Customers
  customers: Record<string, Customer>;
  updateCustomer: (id: string, updates: Partial<Customer>) => void;
  applyDetectedPhoneToCustomer: (customerId: string, phone: string) => void;
  applyDetectedAddressToCustomer: (
    customerId: string,
    parsed: { detail: string; ward: string; district: string; province: string; fullText: string }
  ) => void;

  // Master Data
  tags: Tag[];
  warehouses: Warehouse[];
  products: Product[];

  // POS / Order Creation
  activeRightTab: "INFO" | "ORDER";
  setActiveRightTab: (tab: "INFO" | "ORDER") => void;
  draftOrder: DraftOrderState;
  setDraftField: <K extends keyof DraftOrderState>(field: K, value: DraftOrderState[K]) => void;
  addOrderItem: (product: Product, quantity?: number) => void;
  addComboItem: () => void;
  updateOrderItemQty: (index: number, quantity: number) => void;
  removeOrderItem: (index: number) => void;
  resetDraftOrder: () => void;
  submitCreateOrder: () => Order | null;

  // Orders Management
  orders: Order[];
  updateOrderStatus: (orderId: string, status: OrderStatus) => void;
  bulkUpdateOrdersStatus: (orderIds: string[], status: OrderStatus) => void;
  bulkPushToCarrier: (orderIds: string[], carrier: CarrierProvider) => void;
}

export const useCrmStore = create<CrmStore>((set, get) => ({
  channels: MOCK_CHANNELS,
  selectedChannelId: "ALL",
  setSelectedChannelId: (id) => set({ selectedChannelId: id }),

  conversations: MOCK_CONVERSATIONS,
  selectedConversationId: "conv-1",
  searchQuery: "",
  filterTagId: null,
  filterType: "ALL",
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setFilterTagId: (filterTagId) => set({ filterTagId }),
  setFilterType: (filterType) => set({ filterType }),

  selectConversation: (id) => {
    set((state) => {
      // Mark as read
      const updatedConversations = state.conversations.map((c) =>
        c.id === id ? { ...c, unreadCount: 0 } : c
      );
      return {
        selectedConversationId: id,
        conversations: updatedConversations,
      };
    });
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

  messages: MOCK_MESSAGES,
  sendMessage: (conversationId, content) => {
    if (!content.trim()) return;

    const phones = extractPhonesFromText(content);
    const parsedAddress = parseVietnameseAddress(content);

    const newMsg: Message = {
      id: `msg-${Date.now()}`,
      conversationId,
      senderType: "AGENT",
      senderName: "Nguyễn Hoàng (Sale 1)",
      content: content.trim(),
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
              snippet: content.trim(),
              lastMessageTime: newMsg.timestamp,
              hasPhone: c.hasPhone || phones.length > 0,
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
  },

  customers: MOCK_CUSTOMERS,
  updateCustomer: (id, updates) => {
    set((state) => {
      const existing = state.customers[id];
      if (!existing) return state;
      return {
        customers: {
          ...state.customers,
          [id]: { ...existing, ...updates },
        },
      };
    });
  },

  applyDetectedPhoneToCustomer: (customerId, phone) => {
    const carrier = detectCarrier(phone);
    set((state) => {
      const customer = state.customers[customerId];
      if (!customer) return state;
      const updatedCustomer: Customer = {
        ...customer,
        phone,
        carrier,
      };

      // update conversation phone indicator
      const updatedConversations = state.conversations.map((c) =>
        c.customerId === customerId ? { ...c, customerPhone: phone, hasPhone: true } : c
      );

      return {
        customers: { ...state.customers, [customerId]: updatedCustomer },
        conversations: updatedConversations,
      };
    });
  },

  applyDetectedAddressToCustomer: (customerId, parsed) => {
    set((state) => {
      const customer = state.customers[customerId];
      if (!customer) return state;
      const updatedCustomer: Customer = {
        ...customer,
        province: parsed.province,
        district: parsed.district,
        ward: parsed.ward,
        detailAddress: parsed.detail,
        fullAddress: parsed.fullText,
      };
      return {
        customers: { ...state.customers, [customerId]: updatedCustomer },
      };
    });
  },

  tags: MOCK_TAGS,
  warehouses: MOCK_WAREHOUSES,
  products: MOCK_PRODUCTS,

  // POS State
  activeRightTab: "ORDER",
  setActiveRightTab: (activeRightTab) => set({ activeRightTab }),

  draftOrder: {
    warehouseId: "wh-1",
    items: [
      {
        id: "draft-item-1",
        productId: "prod-1",
        variantId: "v-1",
        productName: "Bột hành sấy lạnh nguyên chất 100g",
        sku: "BH-100G",
        quantity: 2,
        unitPrice: 45000,
        totalPrice: 90000,
      },
      {
        id: "draft-item-2",
        productId: "prod-3",
        variantId: "v-3",
        productName: "Bột tỏi ta cô đơn sấy giòn 100g",
        sku: "BT-100G",
        quantity: 1,
        unitPrice: 55000,
        totalPrice: 55000,
      },
    ],
    isFreeShipping: true,
    isPaid: false,
    paymentMethod: "COD",
    shippingFee: 0,
    discount: 0,
    assignedSale: "Nguyễn Hoàng",
    internalNote: "Khách dặn đóng hộp xốp kỹ",
    printNote: "Cho khách kiểm hàng trước khi thanh toán",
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

  addOrderItem: (product, quantity = 1) => {
    set((state) => {
      const existingIdx = state.draftOrder.items.findIndex(
        (it) => it.productId === product.id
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
          id: `item-${Date.now()}-${Math.random()}`,
          productId: product.id,
          variantId: product.variants[0]?.id,
          productName: product.name,
          sku: product.sku,
          quantity,
          unitPrice: product.basePrice,
          totalPrice: quantity * product.basePrice,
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

  addComboItem: () => {
    // Combo: 2 Bột hành 100g + 1 Bột tỏi 100g = 135k (Tiết kiệm 10k)
    set((state) => {
      const comboItems: OrderItem[] = [
        {
          id: `combo-1-${Date.now()}`,
          productId: "prod-1",
          variantId: "v-1",
          productName: "Bột hành sấy lạnh nguyên chất 100g (Trong Combo)",
          sku: "BH-100G",
          quantity: 2,
          unitPrice: 40000, // Ưu đãi combo
          totalPrice: 80000,
        },
        {
          id: `combo-2-${Date.now()}`,
          productId: "prod-3",
          variantId: "v-3",
          productName: "Bột tỏi ta cô đơn sấy giòn 100g (Trong Combo)",
          sku: "BT-100G",
          quantity: 1,
          unitPrice: 55000,
          totalPrice: 55000,
        },
      ];

      return {
        draftOrder: {
          ...state.draftOrder,
          items: [...state.draftOrder.items, ...comboItems],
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
        draftOrder: {
          ...state.draftOrder,
          items,
        },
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
    set((state) => ({
      draftOrder: {
        warehouseId: "wh-1",
        items: [],
        isFreeShipping: false,
        isPaid: false,
        paymentMethod: "COD",
        shippingFee: 25000,
        discount: 0,
        assignedSale: "Nguyễn Hoàng",
        internalNote: "",
        printNote: "Cho khách kiểm hàng",
        carrierProvider: "GHN",
      },
    }));
  },

  submitCreateOrder: () => {
    const state = get();
    const activeConv = state.conversations.find(
      (c) => c.id === state.selectedConversationId
    );
    if (!activeConv) return null;

    const customer = state.customers[activeConv.customerId];
    if (!customer) return null;

    if (state.draftOrder.items.length === 0) {
      alert("Vui lòng chọn ít nhất một sản phẩm!");
      return null;
    }

    const subtotal = state.draftOrder.items.reduce(
      (acc, item) => acc + item.totalPrice,
      0
    );
    const shipping = state.draftOrder.isFreeShipping
      ? 0
      : state.draftOrder.shippingFee;
    const totalAmount = Math.max(0, subtotal + shipping - state.draftOrder.discount);
    const codAmount = state.draftOrder.isPaid ? 0 : totalAmount;

    const warehouse =
      state.warehouses.find((w) => w.id === state.draftOrder.warehouseId) ||
      state.warehouses[0];

    const randomNum = Math.floor(10000 + Math.random() * 90000);
    const orderCode = `#DH${randomNum}`;

    const newOrder: Order = {
      id: `ord-${Date.now()}`,
      code: orderCode,
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone || "0984561238",
      channelId: activeConv.channelId,
      channelName: activeConv.channelName,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      assignedSale: state.draftOrder.assignedSale,
      status: "NEW",
      paymentMethod: state.draftOrder.paymentMethod,
      isFreeShipping: state.draftOrder.isFreeShipping,
      isPaid: state.draftOrder.isPaid,
      subtotal,
      shippingFee: shipping,
      discount: state.draftOrder.discount,
      totalAmount,
      codAmount,
      fullAddress:
        customer.fullAddress ||
        `${customer.detailAddress}, ${customer.ward}, ${customer.district}, ${customer.province}`,
      province: customer.province || "TP. Hồ Chí Minh",
      district: customer.district || "Quận 8",
      ward: customer.ward || "Phường 4",
      detailAddress: customer.detailAddress || "15 đường 218 Cao Lỗ",
      internalNote: state.draftOrder.internalNote,
      printNote: state.draftOrder.printNote,
      carrierProvider: state.draftOrder.carrierProvider,
      carrierFee: 22000,
      items: [...state.draftOrder.items],
      createdAt: new Intl.DateTimeFormat("vi-VN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date()),
    };

    // Update customer stats & conversation hasOrder
    const updatedCustomer: Customer = {
      ...customer,
      totalOrders: customer.totalOrders + 1,
      totalSpent: customer.totalSpent + totalAmount,
    };

    const updatedConversations = state.conversations.map((c) =>
      c.id === activeConv.id ? { ...c, hasOrder: true } : c
    );

    set((s) => ({
      orders: [newOrder, ...s.orders],
      customers: { ...s.customers, [customer.id]: updatedCustomer },
      conversations: updatedConversations,
    }));

    return newOrder;
  },

  orders: MOCK_ORDERS,
  updateOrderStatus: (orderId, status) => {
    set((state) => ({
      orders: state.orders.map((o) => (o.id === orderId ? { ...o, status } : o)),
    }));
  },

  bulkUpdateOrdersStatus: (orderIds, status) => {
    set((state) => ({
      orders: state.orders.map((o) =>
        orderIds.includes(o.id) ? { ...o, status } : o
      ),
    }));
  },

  bulkPushToCarrier: (orderIds, carrier) => {
    set((state) => ({
      orders: state.orders.map((o) => {
        if (!orderIds.includes(o.id)) return o;
        const fakeTracking = `${carrier}_VN_${Math.floor(100000 + Math.random() * 900000)}`;
        return {
          ...o,
          status: "SHIPPED",
          carrierProvider: carrier,
          carrierTrackingCode: fakeTracking,
        };
      }),
    }));
  },
}));
