// Mapper Prisma -> kieu JSON cua app (src/types/index.ts).
// De frontend + route khoi sua: doc tu Neon xong chuyen ve dung shape cu.
// Anh xa nguoc voi prisma/import-once.cjs (JSON -> Prisma).
import {
  Channel,
  Conversation,
  Customer,
  Message,
  Order,
  Product,
  ProductVariant,
  QuickReply,
  Warehouse,
} from "@/types";
import { baseProductName } from "./utils";
import { sanitizeInternalNote } from "./orderPayment";
import { parseSpxMutualCheckMarker } from "./spxMutualCheck";
import { parseSpxPartialDeliveryMarker } from "./spxPartialDelivery";
import {
  attachmentPlaceholder,
  normalizeMessageAttachments,
} from "./messageAttachments";

function num(v: any): number {
  if (v === null || v === undefined) return 0;
  if (typeof v === "number") return v;
  if (typeof v?.toNumber === "function") return v.toNumber();
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function iso(v: any): string | undefined {
  if (!v) return undefined;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "string") return v;
  return undefined;
}

function ms(v: any): number | undefined {
  if (!v) return undefined;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number") return v;
  return undefined;
}

/** "HH:MM" theo gio dia phuong (giong Intl vi-VN dung trong store cu). */
export function formatHHMM(d: Date | string | null | undefined): string {
  if (!d) return "";
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** Chuoi hien thi "tin nhan cuoi" cua hoi thoai: hom nay -> HH:MM, hom qua -> "Hôm qua", khac -> DD/MM. */
export function formatLastMessageTime(d: Date | string | null | undefined): string {
  if (!d) return "";
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getDate() === b.getDate() && a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
  if (sameDay(date, now)) return formatHHMM(date);
  const yesterday = new Date(now.getTime() - 86400000);
  if (sameDay(date, yesterday)) return "Hôm qua";
  return new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit" }).format(date);
}

export function mapChannelTypeToPlatform(t: string): "FACEBOOK" | "ZALO" {
  return t === "FACEBOOK_PAGE" ? "FACEBOOK" : "ZALO";
}

// ---------------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------------
export function toCustomer(row: any): Customer {
  return {
    id: row.id,
    name: row.name || "Khách",
    phone: row.phone || "",
    carrier: row.carrier || undefined,
    avatar: row.avatar || "",
    email: row.email || undefined,
    dob: row.dob ? (row.dob instanceof Date ? row.dob.toISOString().slice(0, 10) : String(row.dob)) : undefined,
    gender: row.gender || undefined,
    fbUserPsid: row.fbUserPsid || undefined,
    fbGlobalUid: row.fbGlobalUid || undefined,
    fbProfileUrl: row.fbProfileUrl || undefined,
    fbThreadUrl: row.fbThreadUrl || undefined,
    zaloUserId: row.zaloUserId || undefined,
    province: row.province || "",
    district: row.district || "",
    ward: row.ward || "",
    detailAddress: row.detailAddress || "",
    fullAddress: row.fullAddress || "",
    totalOrders: row.totalOrders ?? 0,
    totalSpent: num(row.totalSpent),
    returnRate: row.returnRate ?? 0,
    returnCount: Array.isArray(row.returnHistory)
      ? row.returnHistory.length
      : row._count?.returnHistory ?? row.returnCount ?? undefined,
    returnHistory: Array.isArray(row.returnHistory)
      ? row.returnHistory.map((h: any) => ({
          id: h.id,
          orderId: h.orderId || undefined,
          orderCode: h.orderCode || "",
          trackingCode: h.trackingCode || undefined,
          status: h.status || "RETURNED",
          returnedAt: h.returnedAt
            ? h.returnedAt instanceof Date
              ? h.returnedAt.toISOString()
              : String(h.returnedAt)
            : undefined,
          reason: h.reason || undefined,
          source: h.source || undefined,
          createdAt: h.createdAt
            ? h.createdAt instanceof Date
              ? h.createdAt.toISOString()
              : String(h.createdAt)
            : undefined,
        }))
      : undefined,
    isBlacklisted: !!row.isBlacklisted,
    badReportReason: row.badReportReason || undefined,
    notes: row.notes || undefined,
  };
}

// ---------------------------------------------------------------------------
// Conversation (nhan them customer + channel + tagIds da include)
// ---------------------------------------------------------------------------
export function toConversation(row: any): Conversation {
  const cust = row.customer || {};
  const ch = row.channel || {};
  const tagIds: string[] = Array.isArray(row.tags)
    ? row.tags.map((t: any) => t.tagId || t.id).filter(Boolean)
    : [];
  return {
    id: row.id,
    channelId: row.channelId,
    channelName: ch.name || row.channelId,
    platform: mapChannelTypeToPlatform(ch.type || "FACEBOOK_PAGE"),
    customerId: row.customerId,
    customerName: cust.name || "Khách",
    customerAvatar: cust.avatar || "",
    customerPhone: cust.phone || "",
    customerFbProfileUrl: cust.fbProfileUrl || undefined,
    customerFbThreadUrl: cust.fbThreadUrl || undefined,
    assignedTo: row.assignedToName || "Sale Trực Tuyến",
    status: row.status || "OPEN",
    snippet: row.snippet || "",
    lastMessageTime: formatLastMessageTime(row.lastMessageAt),
    lastMessageAt: iso(row.lastMessageAt),
    updatedAt: iso(row.updatedAt),
    unreadCount: row.unreadCount ?? 0,
    lastReadAt: ms(row.lastReadAt),
    staffReadAt: ms(row.staffReadAt),
    lastAgentMessageAt: ms(row.lastAgentMessageAt),
    lastMessageSenderType: row.lastMessageSenderType || undefined,
    hasPhone: !!row.hasPhone,
    hasOrder: !!row.hasOrder,
    tagIds,
    // Hoi thoai binh luan: 1 khach / 1 bai viet.
    kind: typeof row.id === "string" && row.id.startsWith("fb_comment_") ? "comment" : "message",
    sourceKind:
      row.sourceKind ||
      (typeof row.id === "string" && row.id.startsWith("fb_comment_")
        ? "comment"
        : "message"),
    adInfo:
      row.adOrPostId || row.adOrPostUrl
        ? {
            id: row.adOrPostId || "",
            title: row.adOrPostTitle || "",
            thumbnail: row.adOrPostThumbnail || "",
            url: row.adOrPostUrl || "",
            type: row.adOrPostType || undefined,
            isAd: row.sourceKind === "ad_comment" || row.sourceKind === "dark_post_comment",
            adNames: Array.isArray(row.adNames) ? row.adNames.map(String) : undefined,
            campaignNames: Array.isArray(row.campaignNames)
              ? row.campaignNames.map(String)
              : undefined,
            adAccountIds: Array.isArray(row.adAccountIds)
              ? row.adAccountIds.map(String)
              : undefined,
          }
        : undefined,
    commenterExternalId: row.commenterExternalId || undefined,
    commentRootId: row.commentRootId || undefined,
    isAiActive: !!row.isAiAgentActive,
  };
}

// ---------------------------------------------------------------------------
// Message
// ---------------------------------------------------------------------------
export function toMessage(row: any): Message {
  let detectedAddress: Message["detectedAddress"];
  if (row.detectedAddress) {
    try {
      const parsed =
        typeof row.detectedAddress === "string"
          ? JSON.parse(row.detectedAddress)
          : row.detectedAddress;
      if (parsed && typeof parsed === "object") detectedAddress = parsed;
    } catch {
      detectedAddress = undefined;
    }
  }
  const attachments = normalizeMessageAttachments(row.attachments);
  const rawContent = row.content || "";
  const content =
    attachments.length > 0 &&
    ["[Tệp đính kèm]", "[File âm thanh]", "(Tệp hoặc hình ảnh đính kèm)"].includes(rawContent)
      ? attachmentPlaceholder(attachments[0])
      : rawContent;
  return {
    id: row.id,
    externalMsgId: row.externalMsgId || undefined,
    replyTo: row.replyToExternalMsgId
      ? {
          externalMsgId: row.replyToExternalMsgId,
          content: row.replyToContent || "[Tin nhắn]",
          senderName: row.replyToSenderName || undefined,
        }
      : undefined,
    conversationId: row.conversationId,
    senderType: row.senderType || "CUSTOMER",
    senderName: row.senderName || "",
    senderExternalId: row.senderExternalId || undefined,
    commentParentId: row.commentParentId || undefined,
    commentRootId: row.commentRootId || undefined,
    content,
    timestamp: formatHHMM(row.createdAt),
    // createdAt that (ISO) cho tooltip ngay gio o ChatMiddleColumn
    // (messageTime.resolveMessageDate uu tien createdAt truoc khi ghep
    // gio timestamp voi ngay hoi thoai). Tin cu chi co HH:MM thi van
    // tra "" — helper tu roi ve cach tong hop.
    createdAt: iso(row.createdAt) || "",
    attachments: attachments.length > 0 ? attachments : undefined,
    reactions: Array.isArray(row.reactions) ? row.reactions : undefined,
    detectedPhones:
      Array.isArray(row.detectedPhones) && row.detectedPhones.length > 0
        ? row.detectedPhones
        : undefined,
    detectedAddress,
  };
}

// ---------------------------------------------------------------------------
// Channel (unreadCount truyen vao tu aggregate, mac dinh 0)
// ---------------------------------------------------------------------------
export function toChannel(row: any, unreadCount = 0): Channel {
  return {
    id: row.id,
    name: row.name,
    platform: mapChannelTypeToPlatform(row.type),
    avatar: row.avatar || "",
    externalId: row.externalId,
    unreadCount,
    isConnected: !!row.isConnected,
    defaultWarehouseId: row.defaultWarehouseId || undefined,
    isCombined: !!row.isCombined,
  };
}

// ---------------------------------------------------------------------------
// Warehouse (totalProducts/totalStock truyen vao tu aggregate, mac dinh 0)
// ---------------------------------------------------------------------------
export function toWarehouse(
  row: any,
  totals?: { totalProducts: number; totalStock: number }
): Warehouse {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    phone: row.phone || "",
    address: row.detailAddress || "",
    province: row.province || undefined,
    district: row.district || undefined,
    ward: row.ward || undefined,
    isDefault: !!row.isDefault,
    isActive: row.isActive !== false,
    totalProducts: totals?.totalProducts ?? 0,
    totalStock: totals?.totalStock ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Product (nhan variants + inventories + warehouseName da include/gom san)
// variants: [{...prismaVariant, inventories: [...] }]
// inventories: tat ca ProductInventory cua san pham (ca variantId null)
// ---------------------------------------------------------------------------
export function toProduct(
  row: any,
  variants: any[] = [],
  inventories: any[] = [],
  warehouseNameById?: Map<string, string>
): Product {
  const invByVariant = new Map<string | null, any[]>();
  for (const inv of inventories) {
    const key = (inv.variantId ?? null) as string | null;
    if (!invByVariant.has(key)) invByVariant.set(key, []);
    invByVariant.get(key)!.push(inv);
  }
  const sumStock = (list: any[]) =>
    list.reduce((a, inv) => a + (inv.availableStock ?? 0), 0);
  const sumPhysical = (list: any[]) =>
    list.reduce((a, inv) => a + (inv.physicalStock ?? 0), 0);

  const mappedVariants: ProductVariant[] = variants.map((v) => {
    const vInvs = invByVariant.get(v.id) || [];
    const stockByWarehouse: Record<string, number> = {};
    for (const inv of vInvs) {
      stockByWarehouse[inv.warehouseId] =
        (stockByWarehouse[inv.warehouseId] || 0) + (inv.availableStock ?? 0);
    }
    return {
      id: v.id,
      name: v.name,
      sku: v.sku,
      price: num(v.salePrice),
      costPrice: v.costPrice == null ? undefined : num(v.costPrice),
      weightGrams: v.weightGrams ?? 0,
      stock: sumStock(vInvs),
      stockByWarehouse,
      availableStock: sumStock(vInvs),
    };
  });

  const totalAvailable = sumStock(inventories);
  const totalPhysical = sumPhysical(inventories);
  const firstWhId = inventories[0]?.warehouseId || variants[0]?.inventories?.[0]?.warehouseId;
  return {
    id: row.id,
    name: row.name,
    sku: row.sku,
    barcode: row.barcode || undefined,
    category: row.category || "",
    description: row.description || undefined,
    basePrice: num(row.salePrice),
    costPrice: num(row.costPrice),
    unit: row.unit || "Hộp",
    image: row.imageUrl || "",
    weightGrams: row.weightGrams ?? 0,
    variants: mappedVariants,
    availableStock: totalAvailable,
    physicalStock: totalPhysical,
    shippingStock: row.shippingStock ?? 0,
    minStockAlert: row.minStockAlert ?? undefined,
    allowNegativeStock: !!row.allowNegativeStock,
    status: row.isActive ? "ACTIVE" : "INACTIVE",
    warehouseId: firstWhId || undefined,
    warehouseName: firstWhId ? warehouseNameById?.get(firstWhId) || undefined : undefined,
    createdAt: iso(row.createdAt),
  };
}

// ---------------------------------------------------------------------------
// Order (nhan items + customer + channel + warehouse da include)
// ---------------------------------------------------------------------------
export function toOrder(row: any): Order {
  const mutualCheck = parseSpxMutualCheckMarker(row.carrierNote);
  const cust = row.customer || {};
  const ch = row.channel || {};
  const wh = row.warehouse || {};
  return {
    id: row.id,
    code: row.code,
    orderCode: row.code,
    customerId: row.customerId,
    customerName: row.customerName || cust.name || "",
    customerPhone: row.customerPhone || cust.phone || "",
    customerAvatar: cust.avatar || "",
    customerEmail: cust.email || undefined,
    customerGender: cust.gender || undefined,
    customerDob: cust.dob
      ? cust.dob instanceof Date
        ? cust.dob.toISOString().slice(0, 10)
        : String(cust.dob)
      : undefined,
    receiverName: row.receiverName || undefined,
    receiverPhone: row.receiverPhone || undefined,
    channelId: row.channelId,
    channelName: ch.name || "",
    pageId: row.pageId || undefined,
    pageName: row.pageName || undefined,
    warehouseId: row.warehouseId,
    warehouseName: wh.name || "",
    assignedSale: row.assignedSaleName || "Sale Trực Tuyến",
    status: row.status || "NEW",
    paymentMethod: row.paymentMethod || "COD",
    isFreeShipping: !!row.isFreeShipping,
    isPaid: !!row.isPaid,
    subtotal: num(row.subtotal),
    shippingFee: num(row.shippingFee),
    discount: num(row.discount),
    surcharge: num(row.surcharge),
    // Don cu chi co isPaid (chua co cot transferAmount): suy ra da
    // chuyen khoan du tong don de khong hien lai thanh COD toan bo.
    transferAmount:
      num(row.transferAmount) > 0
        ? num(row.transferAmount)
        : row.isPaid && num(row.totalAmount) > 0
          ? num(row.totalAmount)
          : 0,
    totalAmount: num(row.totalAmount),
    codAmount: num(row.codAmount),
    customerAddress: row.customerAddress || undefined,
    fullAddress: row.fullAddress || "",
    province: row.shippingProvince || "",
    district: row.shippingDistrict || "",
    ward: row.shippingWard || "",
    detailAddress: row.shippingAddress || "",
    internalNote: sanitizeInternalNote(row.internalNote) || undefined,
    printNote: row.printNote || undefined,
    creationSource: row.creationSource || undefined,
    carrierProvider: row.carrierProvider || undefined,
    carrierTrackingCode: row.carrierTrackingCode || undefined,
    carrierFee: row.carrierFee == null ? undefined : num(row.carrierFee),
    carrierNote: row.carrierNote || undefined,
    spxTrackingLink: row.spxTrackingLink || undefined,
    spxStatus: row.spxStatus ?? undefined,
    spxStatusText: row.spxStatusText || undefined,
    spxMutualCheck: mutualCheck?.allowMutualCheck,
    spxMutualCheckFee: mutualCheck?.mutualCheckFee,
    spxPartialDelivery: parseSpxPartialDeliveryMarker(row.carrierNote)?.allowPartialDelivery,
    spxPartialDeliveryFee: parseSpxPartialDeliveryMarker(row.carrierNote)?.partialDeliveryFee,
    reconciled: !!row.reconciled,
    reconciledAt: iso(row.reconciledAt),
    tags: Array.isArray(row.tags) ? row.tags : [],
    items: (row.items || []).map((it: any) => ({
      id: it.id,
      productId: it.productId,
      variantId: it.variantId || undefined,
      // Ten mon hien thi = ten goc trong kho (bo hau to " (ten bien the)"
      // ma don cu da luu, vd "HANH (Hộp 100g)" -> "HANH"). Don moi tao
      // sau nay da luu dung ten goc ngay tu dau.
      productName: baseProductName(it.productName || ""),
      sku: it.sku || "",
      quantity: it.quantity ?? 1,
      unitPrice: num(it.unitPrice),
      totalPrice: num(it.totalPrice),
      discount: num(it.discount),
      weightGrams: num(it.weightGrams),
    })),
    createdAt: iso(row.createdAt) || "",
    updatedAt: iso(row.updatedAt),
  };
}

// ---------------------------------------------------------------------------
// QuickReply
// ---------------------------------------------------------------------------
export function toQuickReply(row: any): QuickReply {
  return {
    id: row.id,
    shortcut: row.shortcut,
    content: row.content || "",
    topic: row.topic || undefined,
    order: row.sortOrder ?? 0,
  };
}
