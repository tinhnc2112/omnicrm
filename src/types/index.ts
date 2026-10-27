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

export interface Customer {
  id: string;
  name: string;
  phone: string;
  carrier?: TelecomCarrier;
  avatar: string;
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
}

export interface MessageAttachment {
  id?: string;
  type: "IMAGE" | "FILE" | "STICKER" | "VIDEO" | "image" | "file";
  url: string;
  previewUrl?: string;
  name?: string;
  size?: number;
}

export interface Message {
  id: string;
  conversationId: string;
  senderType: "CUSTOMER" | "AGENT" | "BOT" | "SYSTEM";
  senderName: string;
  content: string;
  timestamp: string;
  attachments?: MessageAttachment[];
  reactions?: Array<{ emoji: string; count: number; users: string[] }>;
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
  updatedAt?: string;
  unreadCount: number;
  hasPhone: boolean;
  hasOrder: boolean;
  tagIds: string[];
  adInfo?: {
    id: string;
    title: string;
    thumbnail: string;
    url: string;
  };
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
  | "SHIPPED"
  | "DELIVERED"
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
  carrierProvider?: CarrierProvider;
  carrierTrackingCode?: string;
  carrierFee?: number;
  carrierNote?: string;
  carrierDimensions?: string;
  packingStaff?: string;
  careStaff?: string;
  marketer?: string;
  adId?: string;
  tags?: string[];
  items: OrderItem[];
  createdAt: string;
  updatedAt?: string;
}
