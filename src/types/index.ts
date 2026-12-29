export type ChannelPlatform = "FACEBOOK" | "ZALO";

export interface Channel {
  id: string;
  name: string;
  platform: ChannelPlatform;
  avatar: string;
  externalId: string;
  unreadCount: number;
  isConnected: boolean;
  defaultWarehouseId?: string;
  isCombined?: boolean;
  pageCount?: number;
}

export type TelecomCarrier = "Viettel" | "Mobifone" | "Vinaphone" | "Vietnamobile" | "Khác";

export interface CustomerReturnHistoryItem {
  id: string;
  orderId?: string;
  orderCode: string;
  trackingCode?: string;
  status: "RETURNING" | "PARTIAL_RETURN" | "RETURNED" | string;
  returnedAt?: string;
  reason?: string;
  source?: string;
  createdAt?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  carrier?: TelecomCarrier;
  avatar: string;
  email?: string;
  dob?: string;
  gender?: "MALE" | "FEMALE" | "OTHER";
  fbUserPsid?: string;
  fbGlobalUid?: string;
  fbProfileUrl?: string;
  fbThreadUrl?: string;
  zaloUserId?: string;
  province: string;
  district: string;
  ward: string;
  detailAddress: string;
  fullAddress: string;
  totalOrders: number;
  totalSpent: number;
  returnRate: number; // Tỷ lệ bom hàng (%)
  returnCount?: number;
  returnHistory?: CustomerReturnHistoryItem[];
  isBlacklisted: boolean;
  badReportReason?: string;
  notes?: string;
}

export interface Tag {
  id: string;
  name: string;
  color: string; // e.g. '#10b981'
  bgColor: string;
  textColor: string;
  conversationCount?: number; // So hoi thoai dang mang the (API /api/tags tra ve)
}

export interface MessageAttachment {
  id?: string;
  type: "IMAGE" | "FILE" | "STICKER" | "VIDEO" | "AUDIO" | "image" | "file" | "audio";
  url: string;
  previewUrl?: string;
  name?: string;
  size?: number;
  mimeType?: string;
}

export interface MessageReplySnapshot {
  messageId?: string;
  externalMsgId: string;
  content: string;
  senderName?: string;
}

export interface Message {
  id: string;
  externalMsgId?: string;
  replyTo?: MessageReplySnapshot;
  conversationId: string;
  senderType: "CUSTOMER" | "AGENT" | "BOT" | "SYSTEM";
  senderName: string;
  content: string;
  timestamp: string;
  // Gio that cua tin (ISO). Tin cu trong kho JSON khong co -> "".
  // ChatMiddleColumn dung de hien tooltip "HH:MM, DD/MM/YYYY".
  createdAt?: string;
  attachments?: MessageAttachment[];
  reactions?: Array<{ emoji: string; count: number; users: string[] }>;
  // Trang thai gui cua tin optimistic (chi tin Sale vua gui trong phien):
  // sending = dang gui, failed = gui loi (giu noi dung + nut thu lai),
  // sent/undefined = da co tren server.
  sendStatus?: "sending" | "sent" | "failed" | "partial";
  // Tep chua gui duoc trong lan gui thanh cong mot phan (partial):
  // chi cac tep nay duoc gui lai khi bam Thu lai, khong gui lai noi dung.
  sendFailedAttachments?: MessageAttachment[];
  sendError?: string;
  // Giu semantics Human Agent khi thu lai tin gui loi chac chan.
  sendAsHumanAgent?: boolean;
  commentReplyMode?: "public" | "private";
  senderExternalId?: string;
  commentParentId?: string;
  commentRootId?: string;
  // Ket qua gui chua ro (timeout/mat xac nhan): khong cho thu lai de
  // tranh gui trung; can doi chieu doan chat truoc.
  sendUncertain?: boolean;
  detectedPhones?: string[];
  detectedAddress?: {
    original: string;
    parsed: {
      detail: string;
      ward: string;
      district: string;
      province: string;
    };
    fullText: string;
    addressText?: string;
  };
}

export interface QuickReply {
  id: string;
  shortcut: string;
  content: string;
  topic?: string;
  order?: number;
}

export interface Conversation {
  id: string;
  channelId: string;
  channelName: string;
  platform: ChannelPlatform;
  customerId: string;
  customerName: string;
  customerAvatar: string;
  customerPhone?: string;
  customerFbProfileUrl?: string;
  customerFbThreadUrl?: string;
  assignedTo: string;
  status: "OPEN" | "RESOLVED" | "SNOOZED";
  snippet: string;
  lastMessageTime: string;
  // Moc gio tin cuoi (ISO) — danh sach hien + sap xep theo truong nay, KHONG
  // dung updatedAt (@updatedAt tu dong day len moi lan dong bo/ghi, ke ca
  // khi khong co tin moi, lam gio danh sach sai).
  lastMessageAt?: string;
  updatedAt?: string;
  unreadCount: number;
  // Dau ve da xem (read receipt) — 02/12: lastReadAt = moc ms khach doc toi
  // (watermark tu event messaging_reads), lastAgentMessageAt = moc ms cua
  // tin Trang gui moi nhat, lastMessageSenderType = ben gui tin cuoi.
  lastReadAt?: number;
  // Moc nhan vien da doc trong OmniCRM (ms), khac lastReadAt cua khach.
  staffReadAt?: number;
  lastAgentMessageAt?: number;
  lastMessageSenderType?: "CUSTOMER" | "AGENT";
  hasPhone: boolean;
  hasOrder: boolean;
  tagIds: string[];
  // Loai hoi thoai: "message" = Messenger, "comment" = mot khach binh
  // luan tren mot bai viet (khong gop nhieu khach theo bai).
  kind?: "message" | "comment";
  // Nguon chi tiet: tin nhan / binh luan thuong / binh luan quang cao /
  // binh luan bai an (dark post). Dung cho badge + loc trong Hop thu.
  sourceKind?: "message" | "comment" | "ad_comment" | "dark_post_comment";
  adInfo?: {
    id: string;
    title: string;
    thumbnail: string;
    url: string;
    // Loai nguon quang cao/bai viet: "video" | "photo" | "post".
    type?: string;
    isAd?: boolean;
    adNames?: string[];
    campaignNames?: string[];
    adAccountIds?: string[];
  };
  commenterExternalId?: string;
  commentRootId?: string;
  isAiActive: boolean;
}

export interface Warehouse {
  id: string;
  name: string;
  code: string;
  phone: string;
  address: string;
  province?: string;
  district?: string;
  ward?: string;
  isDefault: boolean;
  isActive?: boolean;
  totalProducts?: number;
  totalStock?: number;
}

export interface ProductVariant {
  id: string;
  name: string;
  sku: string;
  barcode?: string;
  price: number;
  costPrice?: number;
  weightGrams: number;
  stock: number;
  // Tồn kho theo từng kho (chuyển kho): { warehouseId: số lượng }.
  // Chưa có thì toàn bộ stock nằm ở kho của sản phẩm.
  stockByWarehouse?: Record<string, number>;
  availableStock?: number;
  totalImport?: number;
  incomingStock?: number;
  returningStock?: number;
  dimensions?: string;
  attributes?: string;
  active?: boolean;
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode?: string;
  category: string;
  keyword?: string;
  productType?: string;
  material?: string;
  tags?: string[];
  supplier?: string;
  importUrl?: string;
  bonusProduct?: string;
  internalNote?: string;
  pricingByWeight?: boolean;
  printStockOnBill?: boolean;
  hideOnBill?: boolean;
  stockAlert?: boolean;
  basePrice: number;
  costPrice?: number;
  unit: string;
  image: string;
  weightGrams: number;
  variants: ProductVariant[];
  availableStock: number;
  physicalStock: number;
  shippingStock?: number;
  minStockAlert?: number;
  allowNegativeStock?: boolean;
  description?: string;
  status?: "ACTIVE" | "INACTIVE";
  warehouseId?: string;
  warehouseName?: string;
  createdAt?: string;
}

export type OrderStatus =
  | "NEW"
  | "PENDING_STOCK"
  | "CONFIRMED"
  | "PACKING"
  | "WAITING_SHIPPER"
  | "SHIPPED"
  | "DELIVERED"
  | "PAID"
  | "RETURNING"
  | "EXCHANGING"
  | "PARTIAL_RETURN"
  | "RETURNED"
  | "CANCELLED";

export type CarrierProvider = "GHN" | "GHTK" | "VIETTEL_POST" | "SPX" | "JT_EXPRESS";

export interface OrderItem {
  id: string;
  productId: string;
  variantId?: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  itemNote?: string;
  weightGrams?: number;
  discount?: number;
}

export interface Order {
  id: string;
  code?: string;
  orderCode?: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerAvatar?: string;
  customerEmail?: string;
  customerGender?: "MALE" | "FEMALE" | "OTHER";
  customerDob?: string;
  receiverName?: string;
  receiverPhone?: string;
  channelId: string;
  channelName: string;
  pageId?: string;
  pageName?: string;
  warehouseId: string;
  warehouseName: string;
  assignedSale: string;
  status: OrderStatus;
  paymentMethod: "COD" | "BANK_TRANSFER";
  isFreeShipping?: boolean;
  isPaid?: boolean;
  subtotal?: number;
  shippingFee: number;
  discount: number;
  surcharge?: number;
  weightGrams?: number;
  transferAmount?: number;
  totalAmount: number;
  codAmount: number;
  customerAddress?: string;
  fullAddress?: string;
  province?: string;
  district?: string;
  ward?: string;
  detailAddress?: string;
  expectedDeliveryDate?: string;
  isPrinted?: boolean;
  internalNote?: string;
  printNote?: string;
  creationSource?: string;
  carrierProvider?: CarrierProvider;
  carrierTrackingCode?: string;
  carrierFee?: number;
  carrierNote?: string;
  carrierDimensions?: string;
  spxTrackingLink?: string;
  spxStatus?: number;
  spxStatusText?: string;
  // Đồng kiểm SPX đã gửi khi tạo vận đơn (suy ra từ marker trong
  // carrierNote): true = cho khách xem hàng không cho thử, false = tắt,
  // undefined = đơn cũ chưa ghi lựa chọn.
  spxMutualCheck?: boolean;
  spxMutualCheckFee?: number;
  // Giao một phần SPX đã gửi khi tạo vận đơn (marker trong carrierNote).
  spxPartialDelivery?: boolean;
  spxPartialDeliveryFee?: number;
  spxPickupTime?: number;
  reconciled?: boolean;
  reconciledAt?: string;
  packingStaff?: string;
  careStaff?: string;
  marketer?: string;
  adId?: string;
  tags?: string[];
  items: OrderItem[];
  createdAt: string;
  updatedAt?: string;
}
