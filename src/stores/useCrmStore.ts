import { create } from "zustand";
import {
  CarrierProvider,
  Channel,
  Conversation,
  Customer,
  Message,
  MessageAttachment,
  MessageReplySnapshot,
  Order,
  OrderItem,
  OrderStatus,
  Product,
  QuickReply,
  Tag,
  Warehouse,
} from "@/types";
import { detectCarrier, extractPhonesFromText } from "@/lib/phoneHelpers";
// parseVietnameseAddress + validateOrderForCarrier keo bang dia gioi JSON
// (~425KB) nen chi dynamic-import khi that su can (gui tin co dia chi /
// day don), khong nam trong bundle chung cua store.
import { fetchProfileViaExtension, batchGetGlobalIdsViaExtension, cancelBatchViaExtension, crawlCommentAuthorsViaExtension, ensureHelperExtensionActive,
  isRealFbcdnAvatarUrl } from "@/lib/extensionBridge";
import type { BatchProgress } from "@/lib/extensionBridge";
import { isPureNumericPsid } from "@/lib/facebookUrlHelper";
import { sanitizeInternalNote } from "@/lib/orderPayment";
import { resolvePartialSend } from "@/lib/messageSendPartialLogic";
import type { DashboardMetrics, ReconciliationSummary } from "@/lib/reportMetrics";

export interface DraftOrderState {
  warehouseId: string;
  items: OrderItem[];
  isFreeShipping: boolean;
  isPaid: boolean;
  paymentMethod: "COD" | "BANK_TRANSFER";
  shippingFee: number;
  discount: number;
  surcharge: number;
  transferAmount: number;
  assignedSale: string;
  internalNote: string;
  printNote: string;
  // Hang VC de trong ("") khi tao/luu don — chi gan khi day don.
  // Truoc day mac dinh "GHN" nen moi don moi luu xong deu hien GHN.
  carrierProvider: CarrierProvider | "";
}

// Draft tin nhan khoa theo tung hoi thoai: doi khach khong mang theo
// noi dung/file/checkbox cap nhat don cua khach truoc; quay lai hoi
// thoai cu thi draft cua hoi thoai do van con.
export interface ConversationDraft {
  content: string;
  attachments: MessageAttachment[];
  humanAgentConfirmed: boolean;
  replyTo?: MessageReplySnapshot;
}
export const EMPTY_CONVERSATION_DRAFT: ConversationDraft = {
  content: "",
  attachments: [],
  humanAgentConfirmed: false,
};

export function emptyDraftOrder(warehouseId = ""): DraftOrderState {
  return {
    warehouseId,
    items: [],
    isFreeShipping: false,
    isPaid: false,
    paymentMethod: "COD",
    shippingFee: 0,
    discount: 0,
    surcharge: 0,
    transferAmount: 0,
    assignedSale: "Sale Trực Tuyến",
    internalNote: "",
    printNote: "", // Ghi chu khong cai mac dinh (anh chot 23/12); dong kiem SPX la lua chon rieng khi day don.
    carrierProvider: "",
  };
}

function cloneDraftOrder(d: DraftOrderState): DraftOrderState {
  return { ...d, items: d.items.map((it) => ({ ...it })) };
}

// Khoa chu draft POS: hoi thoai + khach. Cung khach nhung hoi thoai
// khac (vd binh luan vs Messenger) cung khong dung chung draft.
export function draftOrderOwnerKey(
  conversationId?: string | null,
  customerId?: string | null
): string {
  if (!conversationId && !customerId) return "";
  return `${conversationId || ""}|${customerId || ""}`;
}

// Chuyen draft POS sang chu moi: cat draft dang sua vao kho theo khoa
// cu, nap draft cua chu moi (chua co thi draft trong, chi giu kho mac
// dinh cua shop). Tra {} neu van cung chu.
function switchDraftOrderOwner(
  state: {
    draftOrder: DraftOrderState;
    draftOrderOwnerKey: string;
    draftOrdersByOwner: Record<string, DraftOrderState>;
  },
  nextKey: string
): Partial<CrmStore> {
  if (state.draftOrderOwnerKey === nextKey) return {};
  const byOwner = { ...state.draftOrdersByOwner };
  if (state.draftOrderOwnerKey) {
    byOwner[state.draftOrderOwnerKey] = cloneDraftOrder(state.draftOrder);
  }
  const next = nextKey ? byOwner[nextKey] : undefined;
  return {
    draftOrdersByOwner: byOwner,
    draftOrderOwnerKey: nextKey,
    draftOrder: next
      ? cloneDraftOrder(next)
      : emptyDraftOrder(state.draftOrder.warehouseId),
  };
}

// Hoi thoai nguoi dung danh dau "chua doc" bang tay. Poll delta ep
// unreadCount=0 cho hoi thoai dang mo (selectedConversationId) nen badge
// vua danh dau se mat sau vai giay neu khong co tap nay. Tap giu y dinh
// cua nguoi dung cho toi khi ho mo lai hoi thoai do (selectConversation)
// hoac danh dau tat ca da doc. Chi ton tai trong bo nho (khong persist).
const manuallyUnreadIds = new Set<string>();

// Moc tin moi nhat nhan vien da doc trong phien nay (id -> ms). Dong bo
// tra ve ban ghi cu chua kip ghi nhan da doc thi khong duoc lam hoi thoai
// thanh chua doc lai; chi tin moi hon moc nay moi hien chua doc.
const locallyReadThrough = new Map<string, number>();
const pendingReadStatusPromises = new Set<Promise<unknown>>();

function conversationReadThroughMs(conv: any): number {
  const ms = new Date(conv?.lastMessageAt || conv?.updatedAt || 0).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function unreadAfterLocalRead(conv: any, serverUnread: number): number {
  const through = locallyReadThrough.get(conv?.id);
  if (!through || manuallyUnreadIds.has(conv?.id)) return serverUnread;
  return conversationReadThroughMs(conv) <= through ? 0 : serverUnread;
}

function postReadStatus(body: Record<string, unknown>): Promise<unknown> {
  const promise = fetch("/api/facebook/conversations/read-status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => {});
  pendingReadStatusPromises.add(promise);
  void promise.finally(() => pendingReadStatusPromises.delete(promise));
  return promise;
}

export const DEFAULT_TAGS: Tag[] = [
  { id: "tag-1", name: "Khách Mới", color: "#3b82f6", bgColor: "bg-blue-100", textColor: "text-blue-800" },
  { id: "tag-2", name: "Có SĐT", color: "#f59e0b", bgColor: "bg-amber-100", textColor: "text-amber-800" },
  { id: "tag-3", name: "Đã tạo đơn", color: "#10b981", bgColor: "bg-emerald-100", textColor: "text-emerald-800" },
  { id: "tag-4", name: "Đã gửi hàng", color: "#6366f1", bgColor: "bg-indigo-100", textColor: "text-indigo-800" },
];

export interface OrdersPageParams {
  page?: number;
  pageSize?: number;
  q?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  channelId?: string;
  warehouseId?: string;
}

export interface OrdersSummaryData {
  total: number;
  countsByStatus: Record<string, number>;
  summary: Record<string, number>;
  dashboard: DashboardMetrics;
  reconciliation: ReconciliationSummary;
  recentOrders: Array<{
    id: string;
    code: string;
    orderCode: string;
    customerId: string;
    customerName: string;
    customerPhone: string;
    customerAvatar: string;
    status: string;
    codAmount: number;
    totalAmount: number;
    createdAt: string;
  }>;
}

export interface OrdersPageMeta {
  page: number;
  pageSize: number;
  total: number;
  counts: Record<string, number>;
  summary: Record<string, number> | null;
  isLoading: boolean;
  error: string | null;
}

interface CrmStore {
  // Global & Navigation
  channels: Channel[];
  selectedChannelId: string;
  setSelectedChannelId: (id: string) => void;
  isLoadingInitialData: boolean;
  hasLoadedInitialData: boolean;
  loadAllInitialData: (
    force?: boolean,
    options?: { includeConversations?: boolean }
  ) => Promise<void>;
  // Loi thao tac optimistic (tag/AI/emoji...) de UI hien toast ro rang
  // thay vi gia thanh cong. UI doc roi clearActionError().
  uiError: string | null;
  clearActionError: () => void;

  // Channels Management
  fetchChannels: () => Promise<void>;
  updateChannelConfig: (channelId: string, defaultWarehouseId: string) => Promise<void>;
  toggleCombinedPages: (channelIds: string[]) => Promise<void>;

  // Conversations
  conversations: Conversation[];
  selectedConversationId: string;
  searchQuery: string;
  filterTagId: string | null;
  filterType: "ALL" | "UNREAD" | "HAS_PHONE";
  // Loc theo loai hoi thoai: ALL = ca 2, MESSAGE = chi Messenger,
  // COMMENT = chi binh luan tren bai viet.
  filterKind: "ALL" | "MESSAGE" | "COMMENT" | "AD";
  setSearchQuery: (query: string) => void;
  setFilterTagId: (tagId: string | null) => void;
  setFilterType: (type: "ALL" | "UNREAD" | "HAS_PHONE") => void;
  setFilterKind: (kind: "ALL" | "MESSAGE" | "COMMENT" | "AD") => void;
  selectConversation: (id: string) => void;
  toggleConversationReadStatus: (id: string, targetStatus?: boolean) => void;
  markAllConversationsAsRead: (channelId?: string) => Promise<void>;
  toggleTagOnConversation: (conversationId: string, tagId: string) => void;
  toggleAiAgent: (conversationId: string) => void;

  // Facebook Live Real Data
  isSyncingFacebook: boolean;
  facebookConnectedPage: { id: string; name: string; avatar: string } | null;
  fetchRealFacebookConversations: (options?: { isBackgroundPoll?: boolean; forceFull?: boolean; manualSync?: boolean }) => Promise<void>;
  syncRealFacebookNow: () => Promise<{ success: boolean; count?: number; error?: string; syncComplete?: boolean; syncWarning?: string; spxRefreshed?: number; spxFailed?: number; spxSkipped?: boolean; commentCount?: number; newAdComments?: number; adPosts?: number; adsConfigured?: boolean; adsWarning?: string }>;
  // Tai them hoi thoai cu (cuon xuong cuoi danh sach).
  hasMoreConversations: boolean;
  isLoadingMoreConversations: boolean;
  loadMoreConversations: () => Promise<void>;

  // Tim kiem hoi thoai tren server (tim ca hoi thoai chua tai — vd don
  // ngay 04-05/12 nam sau top 100 — va hoi thoai binh luan theo SDT
  // trong tin nhan). Ket qua luu rieng, khong ghi de danh sach chinh.
  searchResults: Conversation[];
  searchResultsQuery: string;
  isSearchingConversations: boolean;
  searchConversationsRemote: (q: string) => Promise<void>;
  clearConversationSearch: () => void;

  // Quet avatar hang loat (backfill) qua Extension
  avatarBackfill: {
    status: "idle" | "running" | "done" | "stopped" | "error";
    scanned: number;
    withAvatar: number;
    saved: number;
    skipped: number;
    total: number;
    nextBefore: number | null;
    error?: string;
  };
  startAvatarBackfill: () => Promise<void>;
  stopAvatarBackfill: () => void;
  refreshAvatarBackfillState: () => Promise<void>;

  // Messages
  messages: Record<string, Message[]>;
  // Tai tin cua 1 hoi thoai khi bam mo (initial load chi co tin cua hoi
  // thoai moi nhat). Khong co ham nay, hoi thoai cu mo len se trong rong.
  fetchConversationMessages: (conversationId: string) => Promise<void>;
  conversationDrafts: Record<string, ConversationDraft>;
  setConversationDraft: (conversationId: string, patch: Partial<ConversationDraft>) => void;
  clearConversationDraft: (conversationId: string) => void;
  // Tra false khi khong nhan gui (binh luan/loai chua ho tro/file Zalo)
  // de UI giu nguyen draft, khong xoa nhu da gui.
  sendMessage: (conversationId: string, content: string, attachments?: MessageAttachment[], options?: { asHumanAgent?: boolean; replyTo?: MessageReplySnapshot; commentReplyMode?: "public" | "private" }) => boolean;
  retrySendMessage: (conversationId: string, messageId: string) => void;
  toggleMessageReaction: (conversationId: string, messageId: string, emoji: string) => void;

  // Quick Replies (Mẫu trả lời nhanh gõ / như Pancake)
  quickReplies: QuickReply[];
  isQuickReplyAutoSend: boolean;
  setIsQuickReplyAutoSend: (val: boolean) => void;
  isQuickReplySlashEnabled: boolean;
  setIsQuickReplySlashEnabled: (val: boolean) => void;
  fetchQuickReplies: () => Promise<void>;
  addQuickReply: (reply: Omit<QuickReply, "id">) => Promise<{ ok: boolean; error?: string }>;
  updateQuickReply: (reply: QuickReply) => Promise<{ ok: boolean; error?: string }>;
  deleteQuickReply: (id: string) => Promise<{ ok: boolean; error?: string }>;

  // Customers
  customers: Record<string, Customer>;
  updateCustomer: (id: string, updates: Partial<Customer>) => void;
  applyDetectedPhoneToCustomer: (customerId: string, phone: string) => void;
  resolveCustomerFacebookProfile: (params: {
    customerId: string;
    pageId?: string;
    threadId?: string;
    customerPsid?: string;
    customerName?: string;
  }) => Promise<string>;

  // Master Data (Warehouses & Products)
  tags: Tag[];
  fetchTags: () => Promise<void>;
  addTag: (tag: { name: string; color: string }) => Promise<{ ok: boolean; error?: string }>;
  updateTag: (tag: { id: string; name: string; color: string }) => Promise<{ ok: boolean; error?: string }>;
  deleteTag: (id: string) => Promise<{ ok: boolean; error?: string }>;
  warehouses: Warehouse[];
  products: Product[];
  fetchWarehouses: () => Promise<void>;
  createWarehouse: (data: Partial<Warehouse>) => Promise<Warehouse | null>;
  updateWarehouse: (id: string, data: Partial<Warehouse>) => Promise<{ ok: boolean; error?: string }>;
  deleteWarehouse: (id: string) => Promise<{ ok: boolean; error?: string; newDefault?: Warehouse | null }>;
  fetchProducts: () => Promise<void>;
  createProduct: (data: Partial<Product>) => Promise<Product | null>;
  deleteProduct: (id: string) => Promise<boolean | string>;

  // POS / Order Creation
  activeRightTab: "INFO" | "ORDER";
  setActiveRightTab: (tab: "INFO" | "ORDER") => void;
  draftOrder: DraftOrderState;
  draftOrderOwnerKey: string;
  draftOrdersByOwner: Record<string, DraftOrderState>;
  activateDraftOrderOwner: (conversationId?: string | null, customerId?: string | null) => void;
  setDraftField: <K extends keyof DraftOrderState>(field: K, value: DraftOrderState[K]) => void;
  addOrderItem: (product: Product, quantity?: number, variant?: any) => void;
  updateOrderItemQty: (index: number, quantity: number) => void;
  updateOrderItemPrice: (index: number, price: number) => void;
  updateOrderItem: (index: number, updates: Partial<OrderItem>) => void;
  removeOrderItem: (index: number) => void;
  resetDraftOrder: () => void;
  submitCreateOrder: (
    customerOverride?: Partial<Customer>,
    options?: { conversationId?: string; customerId?: string }
  ) => Promise<Order | null>;

  // Orders Management
  orders: Order[];
  fetchOrders: () => Promise<void>;
  // Tong hop server (dashboard/bao cao): khong tai toan bo don.
  ordersSummary: OrdersSummaryData | null;
  fetchOrdersSummary: (params?: {
    dateFrom?: string;
    dateTo?: string;
    recentLimit?: number;
  }) => Promise<OrdersSummaryData | null>;
  // Trang don hang dung pagination server (worker B): ordersPageItems la
  // trang dang xem, ordersById la cache moi don da tai (giu don da chon
  // xuyen trang/loc de day/in). `orders` giu nguyen nghia danh sach day
  // du cho dashboard/bao cao khi cac trang do tu tai.
  ordersPageItems: Order[];
  ordersPageMeta: OrdersPageMeta;
  ordersById: Record<string, Order>;
  fetchOrdersPage: (
    params?: OrdersPageParams,
    options?: { mergeOnly?: boolean }
  ) => Promise<Order[]>;
  deleteOrder: (id: string) => Promise<boolean>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => void;
  updateOrderInfo: (orderId: string, updates: Partial<Order>) => Promise<boolean>;
  // Hủy đơn: chỉ hủy khi đơn đang chờ lấy hàng; nếu đã có vận đơn SPX thì thử hủy
  // vận đơn trước, rồi vẫn hủy đơn local kể cả khi SPX lỗi (SPX chưa có key).
  cancelOrder: (
    orderId: string,
    reason?: string
  ) => Promise<{ spxAttempted: boolean; spxOk: boolean; spxError?: string }>;
  bulkUpdateOrdersStatus: (orderIds: string[], status: OrderStatus) => void;
  bulkPushToCarrier: (
    orderIds: string[],
    carrier: CarrierProvider,
    opts?: { carrierNote?: string; allowMutualCheck?: boolean; allowPartialDelivery?: boolean }
  ) => Promise<{
    pushed: Array<{
      orderId: string;
      code: string;
      trackingCode?: string;
      // Chỉ có ở đơn vừa tạo vận đơn SPX trong lần đẩy này.
      allowMutualCheck?: boolean;
      mutualCheckFee?: number;
      allowPartialDelivery?: boolean;
      partialDeliveryFee?: number;
      partialDeliveryNote?: string;
      verifyMismatch?: string;
    }>;
    blocked: Array<{
      orderId: string;
      code: string;
      missing: string[];
      missingLabels: string[];
      category?: string;
      errorCode?: string;
      retryable?: boolean;
      userAction?: string;
      uncertain?: boolean;
    }>;
  }>;
}

// Trạng thái được phép hủy đơn: đơn đang chờ lấy hàng (chưa giao cho ĐVVC).
export const CANCELLABLE_ORDER_STATUSES: OrderStatus[] = [
  "NEW",
  "PENDING_STOCK",
  "CONFIRMED",
  "PACKING",
  "WAITING_SHIPPER",
];

export function canCancelOrder(status: OrderStatus): boolean {
  return CANCELLABLE_ORDER_STATUSES.includes(status);
}

// Chuyen doi ket qua batch cua Extension ve dang gui len server.
function toBatchAvatarUpdates(batchThreads: any[]) {
  return (batchThreads || []).map((bt: any) => ({
    threadId: bt.threadId,
    globalId: bt.globalId,
    avatarUrl: bt.avatarUrl,
    _dbgKeys: bt._dbgKeys,
    _dbgActorKeys: bt._dbgActorKeys,
    _dbgThreadPic: bt._dbgThreadPic,
    _dbgActorPic: bt._dbgActorPic,
    _dbgSquareImage: bt._dbgSquareImage,
    _dbgImage: bt._dbgImage,
    _dbgBigImageSrc: bt._dbgBigImageSrc,
  }));
}

// Ap dung avatar moi vao state: chi ghi de khi avatar hien tai CHUA phai anh fbcdn that.
function applyBatchAvatarUpdates(
  state: { conversations: Conversation[]; customers: Record<string, Customer> },
  batchThreads: any[]
): { conversations: Conversation[]; customers: Record<string, Customer> } {
  const exactThread = (url: string | undefined, threadId: unknown) => {
    const m = String(url || "").match(/\/inbox\/(\d+)(?:[/?#]|$)/);
    return Boolean(m && String(threadId || "") === m[1]);
  };
  const updatedConvs = state.conversations.map((c) => {
    const cust = state.customers[c.customerId];
    const match = (batchThreads || []).find(
      (bt: any) =>
        exactThread(c.customerFbThreadUrl, bt.threadId) ||
        exactThread(cust?.fbThreadUrl, bt.threadId) ||
        (cust?.fbGlobalUid && String(cust.fbGlobalUid) === String(bt.globalId || ""))
    );
    if (!match) return c;
    const nextAvatar = isRealFbcdnAvatarUrl(match.avatarUrl) ? (match.avatarUrl as string) : undefined;
    return {
      ...c,
      customerFbProfileUrl: `https://facebook.com/${match.globalId}`,
      ...(nextAvatar && !isRealFbcdnAvatarUrl(c.customerAvatar) ? { customerAvatar: nextAvatar } : {}),
    };
  });
  const updatedCusts = { ...state.customers };
  for (const bt of batchThreads || []) {
    for (const cid in updatedCusts) {
      const cust = updatedCusts[cid];
      if (
        exactThread(cust.fbThreadUrl, bt.threadId) ||
        (cust.fbGlobalUid && String(cust.fbGlobalUid) === String(bt.globalId || ""))
      ) {
        cust.fbGlobalUid = bt.globalId;
        cust.fbProfileUrl = `https://facebook.com/${bt.globalId}`;
        if (isRealFbcdnAvatarUrl(bt.avatarUrl) && !isRealFbcdnAvatarUrl(cust.avatar)) {
          cust.avatar = bt.avatarUrl;
        }
      }
    }
  }
  return { conversations: updatedConvs, customers: updatedCusts };
}

// Server da khop dung khach (thread/UID/Graph thread map) va tra ve
// resolvedAvatars theo customerId: ap dung thang vao danh sach Hop thu
// theo customerId nhu duong click mo hoi thoai, khong phu thuoc link
// thread tren client co khop hay khong. Day la diem truoc day khien
// avatar chi hien sau khi click vao cuoc tro chuyen.
function applyResolvedAvatars(
  state: { conversations: Conversation[]; customers: Record<string, Customer> },
  resolved: any[]
): { conversations: Conversation[]; customers: Record<string, Customer> } {
  const byCustomer = new Map<string, any>();
  for (const r of resolved || []) {
    if (r?.customerId && isRealFbcdnAvatarUrl(r.avatarUrl)) {
      byCustomer.set(String(r.customerId), r);
    }
  }
  if (byCustomer.size === 0) return state;
  const conversations = state.conversations.map((c) => {
    const r = byCustomer.get(c.customerId);
    if (!r || isRealFbcdnAvatarUrl(c.customerAvatar)) return c;
    return {
      ...c,
      customerAvatar: r.avatarUrl as string,
      ...(r.globalId
        ? { customerFbProfileUrl: `https://facebook.com/${r.globalId}` }
        : {}),
    };
  });
  const customers = { ...state.customers };
  for (const [cid, r] of byCustomer) {
    const cust = customers[cid];
    if (cust && !isRealFbcdnAvatarUrl(cust.avatar)) {
      customers[cid] = {
        ...cust,
        avatar: r.avatarUrl as string,
        ...(r.globalId
          ? { fbGlobalUid: String(r.globalId), fbProfileUrl: `https://facebook.com/${r.globalId}` }
          : {}),
      };
    }
  }
  return { conversations, customers };
}

// Luu ket qua quet Extension xuong server roi cap nhat danh sach ngay
// theo customerId server tra ve (kem khop thread tren client lam du phong).
async function saveBatchAvatarsAndApply(
  pageId: string,
  batchThreads: any[],
  extraBody: Record<string, unknown> = {}
): Promise<any | null> {
  try {
    const res = await fetch("/api/facebook/batch-save-profiles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pageId,
        updates: toBatchAvatarUpdates(batchThreads),
        ...extraBody,
      }),
    });
    const data = await res.json().catch(() => ({}));
    useCrmStore.setState((state) =>
      applyResolvedAvatars(
        applyBatchAvatarUpdates(state, batchThreads),
        Array.isArray(data?.resolvedAvatars) ? data.resolvedAvatars : []
      )
    );
    return res.ok && data?.ok ? data : null;
  } catch {
    useCrmStore.setState((state) => applyBatchAvatarUpdates(state, batchThreads));
    return null;
  }
}

// Avatar that nhat trong cac nguon cua cung 1 khach: du lieu khach server
// vua tra, avatar tren hoi thoai, avatar cu trong store. Danh sach phai
// hien anh that ngay khi tai, khong cho click mo hoi thoai moi nap.
function bestCustomerAvatar(...candidates: unknown[]): string {
  for (const c of candidates) {
    if (isRealFbcdnAvatarUrl(c)) return c;
  }
  for (const c of candidates) {
    if (typeof c === "string" && c) return c;
  }
  return "";
}

async function resolveMissingTopAvatarsViaFallback(): Promise<void> {
  const missing = useCrmStore.getState().conversations
    .filter((c: any) => String(c.id || "").startsWith("fb_conv_") && !isRealFbcdnAvatarUrl(c.customerAvatar))
    .slice(0, 20);
  const customerIds = [...new Set(missing.map((c: any) => c.customerId).filter(Boolean))];
  if (!customerIds.length) return;
  const res = await fetch("/api/facebook/avatar-fallback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerIds }),
  }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : {};
  if (Array.isArray(data?.resolvedAvatars) && data.resolvedAvatars.length) {
    useCrmStore.setState((state) => applyResolvedAvatars(state, data.resolvedAvatars));
  }
}

function missingTopMessengerAvatar(convs: Conversation[]): boolean {
  return (convs || [])
    .filter((c: any) => String(c.id || "").startsWith("fb_conv_"))
    .slice(0, 35)
    .some((c: any) => !isRealFbcdnAvatarUrl(c.customerAvatar));
}

// Quet avatar 60 hoi thoai gan nhat ngay khi danh sach Hop thu tai,
// khong cho click mo hoi thoai. Extension/content script co the nap cham
// hon app: thu lai nhieu lan trong ~45 giay thay vi bo qua han (truoc day
// chi thu 1 lan sau 1,5 giay, Extension chua san sang la danh sach dung
// chu cai dau, click vao hoi thoai moi goi thang Extension nen anh moi
// hien). Thanh cong moi tinh throttle 15 phut; that bai het luot thi
// nghi 5 phut roi lan tai/poll sau thu lai, khong can F5/click.
async function scanTopConversationAvatars(
  pageId: string,
  manualSync = false
): Promise<void> {
  const g = globalThis as any;
  if (g.__avatarTopScanInFlight) return;
  const now = Date.now();
  const hasMissingTop = missingTopMessengerAvatar(useCrmStore.getState().conversations);
  // Còn khách Messenger đầu danh sách thiếu avatar thật thì không nghỉ
  // 15 phút như lượt làm mới URL thường: thử lại mỗi phút tới khi có ảnh.
  if (!manualSync && !hasMissingTop && now - Number(g.__avatarTopScanAt || 0) < 15 * 60 * 1000) return;
  if (!manualSync && hasMissingTop && now - Number(g.__avatarTopScanAt || 0) < 60 * 1000) return;
  if (!manualSync && now - Number(g.__avatarTopScanFailAt || 0) < 60 * 1000) return;
  g.__avatarTopScanInFlight = true;
  try {
    for (let attempt = 0; attempt < 6; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 5000));
      if (!(await ensureHelperExtensionActive())) continue;
      const st = useCrmStore.getState();
      if (st.avatarBackfill.status === "running") {
        g.__avatarTopScanAt = Date.now();
        return;
      }
      await st.refreshAvatarBackfillState();
      const bf = useCrmStore.getState().avatarBackfill;
      if (bf.status !== "done" && bf.status !== "running") {
        // Trang dau backfill quet 50 hoi thoai moi nhat va cap nhat
        // danh sach theo tung trang.
        await useCrmStore.getState().startAvatarBackfill();
        g.__avatarTopScanAt = Date.now();
        return;
      }
      if (bf.status === "running") {
        g.__avatarTopScanAt = Date.now();
        return;
      }
      const batchThreads = await batchGetGlobalIdsViaExtension({
        pageId,
        maxThreadCount: 60,
        timeoutMs: 10000,
      });
      if (Array.isArray(batchThreads) && batchThreads.length > 0) {
        await saveBatchAvatarsAndApply(pageId, batchThreads);
        // Extension trả thread chưa đủ nghĩa là khách đầu danh sách đã
        // có avatar. Còn thiếu thì hẹn thử lại sau 1 phút, không khóa
        // 15 phút khiến khách mới đứng chữ cái như regression 29/12.
        if (missingTopMessengerAvatar(useCrmStore.getState().conversations)) {
          await resolveMissingTopAvatarsViaFallback().catch(() => {});
        }
        if (missingTopMessengerAvatar(useCrmStore.getState().conversations)) {
          g.__avatarTopScanFailAt = Date.now();
        } else {
          g.__avatarTopScanAt = Date.now();
        }
        return;
      }
    }
    await resolveMissingTopAvatarsViaFallback().catch(() => {});
    if (!missingTopMessengerAvatar(useCrmStore.getState().conversations)) {
      g.__avatarTopScanAt = Date.now();
      return;
    }
    g.__avatarTopScanFailAt = Date.now();
  } catch {
    g.__avatarTopScanFailAt = Date.now();
  } finally {
    g.__avatarTopScanInFlight = false;
  }
}

// Hook avatar cho tin nhan moi (giong Pancake: tin moi ve la co anh ngay).
// Sau moi lan poll, tim hoi thoai MOI/CAP NHAT nhung chua co anh fbcdn that
// roi hoi Extension quet nho 10 thread moi nhat (thread cua tin moi luon
// nam trong top nay). Chong goi trung: toi da 1 lan chay, toi da 1 lan/30s,
// moi hoi thoai nghi 10 phut sau 1 lan goi. Khong goi khi backfill dang chay
// (backfill da quet het, trang dau cua no la 50 hoi thoai moi nhat).
async function resolveAvatarsForFreshConversations(
  convs: Conversation[],
  prevById: Map<string, Conversation>
): Promise<void> {
  try {
    if ((globalThis as any).__avatarFreshInFlight) return;
    const st = useCrmStore.getState();
    if (st.avatarBackfill.status === "running") return;
    if (!(await ensureHelperExtensionActive())) return;
    const now = Date.now();
    if (now - ((globalThis as any).__avatarFreshLastAt || 0) < 30000) return;
    const cooldown: Map<string, number> =
      (globalThis as any).__avatarFreshCooldown ||
      ((globalThis as any).__avatarFreshCooldown = new Map());
    const fresh = (convs || [])
      .filter((c) => {
        if (isRealFbcdnAvatarUrl(c.customerAvatar)) return false;
        const prev = prevById.get(c.id);
        const changed = !prev || prev.snippet !== c.snippet || prev.updatedAt !== c.updatedAt;
        const isTopMessenger = String(c.id || "").startsWith("fb_conv_") && convs.indexOf(c) < 35;
        if (!changed && !isTopMessenger) return false;
        return now - (cooldown.get(c.id) || 0) > 2 * 60 * 1000;
      })
      .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))
      .slice(0, 5);
    if (fresh.length === 0) return;
    (globalThis as any).__avatarFreshInFlight = true;
    (globalThis as any).__avatarFreshLastAt = now;
    fresh.forEach((c) => cooldown.set(c.id, now));
    try {
      const pageId = st.facebookConnectedPage?.id || "1268198526371807";
      const batchThreads = await batchGetGlobalIdsViaExtension({
        pageId,
        maxThreadCount: 60,
        timeoutMs: 15000,
      });
      if (Array.isArray(batchThreads) && batchThreads.length > 0) {
        await saveBatchAvatarsAndApply(pageId, batchThreads);
      }
    } finally {
      (globalThis as any).__avatarFreshInFlight = false;
    }
  } catch {
    // Ignore background avatar errors
  }
}

// Tự động khôi phục tên/avatar người bình luận: hàng đợi bền vững phía
// server tự nhận mọi hội thoại thiếu danh tính (cũ, mới qua webhook,
// đồng bộ). Vòng lặp nền trong app tự nhận nhóm tới hạn khi Extension
// sẵn sàng, quét tuần tự có giãn cách, lỗi thì báo server hẹn thử lại
// backoff. Anh không phải bấm quét; nút trong Cài đặt chỉ là dự phòng.
export interface CommentIdentityQueueStatus {
  queued: number;
  due: number;
  waiting: number;
  running: number;
  nextRetryAt: number | null;
  lastSuccessAt: number | null;
  totalRecovered: number;
  extensionReady: boolean | null;
  updatedAt: number;
}

const COMMENT_IDENTITY_TICK_MS = 2 * 60 * 1000;
const COMMENT_IDENTITY_GROUP_GAP_MS = 20 * 1000;

function setCommentIdentityStatus(patch: Partial<CommentIdentityQueueStatus>) {
  const g = globalThis as any;
  g.__commentIdentityStatus = {
    queued: 0, due: 0, waiting: 0, running: 0, nextRetryAt: null,
    lastSuccessAt: null, totalRecovered: 0, extensionReady: null,
    ...(g.__commentIdentityStatus || {}),
    ...patch,
    updatedAt: Date.now(),
  };
  try {
    window.dispatchEvent(new CustomEvent("omnicrm:comment-identity-status", {
      detail: g.__commentIdentityStatus,
    }));
  } catch {}
}

export function getCommentIdentityStatus(): CommentIdentityQueueStatus | null {
  return (globalThis as any).__commentIdentityStatus || null;
}

async function reportCommentIdentityFailure(group: any, error: string) {
  await fetch("/api/facebook/comments/identity", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      failures: [{
        conversationIds: group.conversationIds,
        leaseToken: group.leaseToken,
        error,
      }],
    }),
  }).catch(() => null);
}

async function runCommentIdentityQueueOnce(): Promise<void> {
  const g = globalThis as any;
  if (g.__commentIdentityWorkerInFlight) return;
  // Avatar Messenger là việc chính của Hộp thư: còn khách đầu danh
  // sách thiếu ảnh hoặc lượt quét avatar đang chạy thì nhường Extension,
  // không để hàng đợi bình luận chiếm phiên Facebook nhiều phút.
  if (g.__avatarTopScanInFlight || g.__avatarFreshInFlight || missingTopMessengerAvatar(useCrmStore.getState().conversations)) return;
  g.__commentIdentityWorkerInFlight = true;
  try {
    // Extension chưa sẵn sàng (chưa reload bản mới/Edge chưa mở): không
    // nhận việc, không tính lỗi, tick sau tự thử lại.
    if (!(await ensureHelperExtensionActive(5000))) {
      setCommentIdentityStatus({ extensionReady: false });
      return;
    }
    setCommentIdentityStatus({ extensionReady: true });
    const res = await fetch("/api/facebook/comments/identity", { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) return;
    if (data.stats) setCommentIdentityStatus(data.stats);
    if (!Array.isArray(data.groups) || !data.groups.length) return;

    let updated = 0;
    for (const [index, group] of data.groups.slice(0, 1).entries()) {
      if (index > 0) {
        await new Promise((resolve) => setTimeout(resolve, COMMENT_IDENTITY_GROUP_GAP_MS));
      }
      let authors: any[] = [];
      let crawlError = "";
      try {
        authors = await crawlCommentAuthorsViaExtension({
          pageId: group.pageId,
          postId: group.postId,
          commentIds: group.commentIds,
          timeoutMs: 60000,
        });
      } catch (e: any) {
        crawlError = e?.message || "Extension quét tên/avatar bị lỗi/timeout";
      }
      if (!authors.length) {
        await reportCommentIdentityFailure(
          group,
          crawlError || "Extension chưa tìm thấy tên/avatar cho nhóm bình luận này"
        );
        continue;
      }
      const saveRes = await fetch("/api/facebook/comments/identity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ authors }),
      }).catch(() => null);
      const saved = saveRes ? await saveRes.json().catch(() => ({})) : {};
      if (saveRes?.ok && saved.success) {
        updated += saved.updatedConversations || 0;
        // Hội thoại trong nhóm chưa được khôi phục đủ tên+avatar:
        // hẹn thử lại giãn cách thay vì bỏ quên.
        const recovered = Number(saved.completedJobs || 0);
        if (recovered < group.conversationIds.length) {
          await reportCommentIdentityFailure(
            group,
            "Đã quét nhưng chưa đủ tên/avatar cho toàn bộ khách trong bài"
          );
        }
      } else {
        await reportCommentIdentityFailure(group, saved?.error || "Lưu tên/avatar thất bại");
      }
    }
    if (updated > 0) {
      await useCrmStore.getState().fetchRealFacebookConversations({ forceFull: true, isBackgroundPoll: true });
    }
  } catch {
    // Tick sau tự thử lại; trạng thái hàng đợi vẫn nằm phía server.
  } finally {
    g.__commentIdentityWorkerInFlight = false;
  }
}

// Khởi động vòng lặp nền một lần cho mỗi tab: chạy ngay, lặp mỗi 45 giây,
// và chạy ngay khi tab được nhìn lại. Lease phía server chống hai tab
// quét trùng cùng một bài.
export function startCommentIdentityWorker(): void {
  const g = globalThis as any;
  if (typeof window === "undefined" || g.__commentIdentityWorkerStarted) return;
  g.__commentIdentityWorkerStarted = true;
  void runCommentIdentityQueueOnce();
  g.__commentIdentityWorkerTimer = setInterval(() => {
    void runCommentIdentityQueueOnce();
  }, COMMENT_IDENTITY_TICK_MS);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void runCommentIdentityQueueOnce();
  });
}

// Kích hoạt ngay khi có bình luận mới (webhook/poll/đồng bộ) thay vì chờ tick.
function scanCommentIdentities(convs: Conversation[]): void {
  const hasUnknown = (convs || []).some(
    (c: any) =>
      String(c.id || "").startsWith("fb_comment_") &&
      (c.customerName === "Khách bình luận" || !isRealFbcdnAvatarUrl(c.customerAvatar))
  );
  startCommentIdentityWorker();
  if (hasUnknown) void runCommentIdentityQueueOnce();
}

// Moc poll delta (ms epoch) — client gui len server qua ?since=.
// 0 = chua co moc (lan dau) -> server tra initial load 60 hoi thoai.
// Chi tang sau moi poll thanh cong; poll loi thi giu moc cu de lan sau lay bu.
let lastPollAtMs = 0;
let lastPollId = "";


// ---------- Helper dung chung (frontend) ----------

// Chong goi trung cac fetch master data: nhieu component cung mount
// (navbar + trang) chi tao 1 request dang bay cho moi khoa.
const inflightByKey = new Map<string, Promise<unknown>>();
function dedupeInflight<T>(key: string, run: () => Promise<T>): Promise<T> {
  const existing = inflightByKey.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = run().finally(() => {
    if (inflightByKey.get(key) === promise) inflightByKey.delete(key);
  });
  inflightByKey.set(key, promise);
  return promise;
}

// Chay cac tac vu bootstrap voi gioi han song song de khong tranh pool DB.
async function runWithConcurrency(
  tasks: Array<() => Promise<unknown>>,
  limit: number
): Promise<void> {
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
    while (index < tasks.length) {
      const task = tasks[index++];
      await task().catch(() => {});
    }
  });
  await Promise.all(workers);
}

// Thao tac optimistic dang cho server xac nhan: poll khong duoc ghi de
// tag/AI dang cho, va bam lap cung 1 thao tac bi bo qua (tranh rollback
// de len nhau).
const pendingTagKeys = new Set<string>();
const pendingAiKeys = new Set<string>();
const pendingReactionKeys = new Set<string>();
const pendingConvIds = new Set<string>();

async function readApiError(res: Response, fallback: string): Promise<string> {
  const data = (await res.json().catch(() => null)) as
    | { error?: string; message?: string }
    | null;
  return data?.error || data?.message || fallback;
}

// Gop tin server vao tin local ma khong lam mat tin optimistic:
// - tin dang gui / gui loi luon giu lai (ke ca khi initial load thay the)
// - tin optimistic da gui thanh cong ma server da co ban that (cung noi
//   dung, cung ben gui, lech gio <= 2 phut) thi bo ban tam, tranh trung.
function isTempMessage(m: Message): boolean {
  return m.id.startsWith("msg-temp-") || m.id.startsWith("msg-");
}
function reconcileMessages(existing: Message[], incoming: Message[]): Message[] {
  const incomingIds = new Set(incoming.map((m) => m.id));
  const keptLocal = existing.filter((m) => {
    if (incomingIds.has(m.id)) return false;
    if (m.sendStatus === "sending" || m.sendStatus === "failed" || m.sendStatus === "partial") return true;
    if (!isTempMessage(m)) return true;
    const tempTime = m.createdAt ? new Date(m.createdAt).getTime() : 0;
    const hasServerCopy = incoming.some(
      (srv) =>
        srv.senderType === m.senderType &&
        (srv.content || "") === (m.content || "") &&
        (!tempTime ||
          !srv.createdAt ||
          Math.abs(new Date(srv.createdAt).getTime() - tempTime) <= 2 * 60 * 1000)
    );
    return !hasServerCopy;
  });
  return [...incoming, ...keptLocal].sort(
    (a, b) =>
      new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );
}

// Cap nhat 1 don o moi noi dang giu no: danh sach day du, trang dang xem
// va cache theo id (don da chon xuyen trang).
function patchOrderEverywhere(
  state: Pick<CrmStore, "orders" | "ordersPageItems" | "ordersById">,
  orderId: string,
  patch: Partial<Order>
): Pick<CrmStore, "orders" | "ordersPageItems" | "ordersById"> {
  const apply = (o: Order) => (o.id === orderId ? { ...o, ...patch } : o);
  const cached = state.ordersById[orderId];
  return {
    orders: state.orders.map(apply),
    ordersPageItems: state.ordersPageItems.map(apply),
    ordersById: cached
      ? { ...state.ordersById, [orderId]: { ...cached, ...patch } }
      : state.ordersById,
  };
}

function upsertOrdersIntoCache(
  cache: Record<string, Order>,
  list: Order[]
): Record<string, Order> {
  if (list.length === 0) return cache;
  const next = { ...cache };
  for (const o of list) next[o.id] = o;
  return next;
}

let tempMessageCounter = 0;
const messageTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
});
let ordersPageRequestSeq = 0;
let lastOrdersPageParams: OrdersPageParams = { page: 1, pageSize: 50 };
const bootstrapLoadedAt = { master: 0, conversations: 0 };
let bootstrapInFlight: Promise<void> | null = null;


type StoreSet = (
  partial:
    | Partial<CrmStore>
    | ((state: CrmStore) => Partial<CrmStore> | CrmStore)
) => void;
type StoreGet = () => CrmStore;

// Gui that 1 tin optimistic (dung chung cho gui moi + thu lai). Thanh
// cong: thay bang tin server neu API tra ve, khong thi danh dau sent
// (poll se doi chieu va bo ban tam). Loi: giu nguyen tin + sendError de
// UI hien nut thu lai, khong xoa tin, khong gia thanh cong.
async function deliverMessage(
  set: StoreSet,
  get: StoreGet,
  conversationId: string,
  messageId: string
): Promise<void> {
  const msg = (get().messages[conversationId] || []).find((m) => m.id === messageId);
  if (!msg) return;
  const patchMessage = (patch: Partial<Message>) =>
    set((state) => ({
      messages: {
        ...state.messages,
        [conversationId]: (state.messages[conversationId] || []).map((m) =>
          m.id === messageId ? { ...m, ...patch } : m
        ),
      },
    }));
  const markFailed = (error: string, uncertain = false) =>
    patchMessage({ sendStatus: "failed", sendError: error, sendUncertain: uncertain || undefined });
  const markSent = (serverMessage?: Message) => {
    if (serverMessage && serverMessage.id && serverMessage.id !== messageId) {
      set((state) => {
        const list = state.messages[conversationId] || [];
        if (list.some((m) => m.id === serverMessage.id)) {
          return {
            messages: {
              ...state.messages,
              [conversationId]: list.filter((m) => m.id !== messageId),
            },
          };
        }
        return {
          messages: {
            ...state.messages,
            [conversationId]: list.map((m) =>
              m.id === messageId
                ? {
                    ...serverMessage,
                    detectedPhones: m.detectedPhones,
                    detectedAddress: m.detectedAddress,
                    sendStatus: "sent" as const,
                    sendError: undefined,
                    sendFailedAttachments: undefined,
                  }
                : m
            ),
          },
        };
      });
      return;
    }
    patchMessage({ sendStatus: "sent", sendError: undefined, sendFailedAttachments: undefined });
  };

  try {
    if (conversationId.startsWith("fb_conv_")) {
      const currentConv = get().conversations.find((c) => c.id === conversationId);
      const cust = currentConv ? get().customers[currentConv.customerId] : null;
      const convParts = conversationId.replace("fb_conv_", "").split("_");
      const recipientPsid = cust?.fbUserPsid || convParts[convParts.length - 1];
      if (!recipientPsid) {
        markFailed("Không tìm thấy người nhận Facebook của hội thoại này");
        return;
      }
      // Thu lai sau gui thanh cong mot phan: chi gui cac tep chua gui
      // duoc, khong gui lai noi dung da den tay khach.
      const retryAttachmentsOnly =
        msg.sendFailedAttachments && msg.sendFailedAttachments.length > 0
          ? msg.sendFailedAttachments
          : null;
      const sentAttachments = retryAttachmentsOnly || msg.attachments || [];
      const res = await fetch("/api/facebook/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId,
          replyToMessageId: retryAttachmentsOnly ? undefined : msg.replyTo?.messageId,
          recipientPsid,
          channelId: currentConv?.channelId,
          text: retryAttachmentsOnly ? "" : msg.content,
          attachments: sentAttachments.length > 0 ? sentAttachments : undefined,
          // Human Agent chi khi nhan vien da xac nhan tu soan/gui tay
          // o hop thu; thu lai giu nguyen lua chon cua tin goc.
          asHumanAgent: msg.sendAsHumanAgent === true ? true : undefined,
          manualHumanReply: msg.sendAsHumanAgent === true ? true : undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | {
            success?: boolean;
            // Contract thanh cong mot phan (nhom API): success=true nhung
            // partial=true kem failedAttachments/failedAttachmentIndexes
            // chi ro tep nao chua gui duoc. Chua co cac truong nay thi
            // store suy ra tu attachmentResults ngan hon so tep da gui.
            partial?: boolean;
            error?: string;
            message?: Message;
            data?: Message | { message?: Message };
            textResult?: { message_id?: string } | null;
            attachmentResults?: unknown[];
            failedAttachments?: MessageAttachment[];
            failedAttachmentIndexes?: number[];
            uncertain?: boolean;
            uncertainAttachmentIndexes?: number[];
          }
        | null;
      if (!res.ok || data?.success === false) {
        const sendError = new Error(data?.error || "Không gửi được tin nhắn qua Facebook") as Error & {
          uncertain?: boolean;
        };
        sendError.uncertain = data?.uncertain === true;
        throw sendError;
      }
      const serverMessage =
        data?.message ||
        (data?.data && "message" in data.data ? data.data.message : undefined) ||
        (data?.data && "id" in data.data ? (data.data as Message) : undefined);
      // Thanh cong mot phan: noi dung da gui nhung mot so tep chua gui
      // duoc (server nuot loi tep khi text thanh cong). Khong danh dau
      // sent sach; tach tep loi thanh tin partial rieng de thu lai chi
      // gui tep do, khong gui lai noi dung.
      const partialResolution = resolvePartialSend({
        status: res.status,
        data,
        sentAttachments,
        retryAttachmentsOnly: Boolean(retryAttachmentsOnly),
        hasText: Boolean(msg.content.trim()),
        hasServerMessage: Boolean(serverMessage),
      });
      const failedAttachments = partialResolution.failedAttachments;
      const textMissing = partialResolution.textMissing;
      if (partialResolution.isPartial) {
        if (textMissing && failedAttachments.length === 0) {
          markFailed("Máy chủ chưa xác nhận đã gửi nội dung tin nhắn. Chưa đánh dấu đã gửi.");
          return;
        }
        const knownFailed = failedAttachments.length > 0;
        const partialAttachments = knownFailed ? failedAttachments : sentAttachments;
        set((state) => {
          const list = state.messages[conversationId] || [];
          const next = list.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  sendStatus: "sent" as const,
                  sendError: undefined,
                  sendFailedAttachments: undefined,
                  attachments: (m.attachments || []).filter(
                        (a) =>
                          !partialAttachments.some(
                            (f) => f === a || (f.url && f.url === a.url)
                          )
                      ),
                }
              : m
          );
          if (partialAttachments.length > 0) {
            next.push({
              ...msg,
              id: `msg-temp-${Date.now()}-${++tempMessageCounter}`,
              content: "",
              replyTo: undefined,
              attachments: partialAttachments,
              sendStatus: "partial" as const,
              sendError: knownFailed
                ? `Đã gửi nội dung nhưng ${partialAttachments.length}/${sentAttachments.length} tệp chưa gửi được.`
                : "Đã gửi nội dung nhưng một số tệp chưa gửi được (máy chủ chưa cho biết tệp nào).",
              sendFailedAttachments: partialAttachments,
              sendUncertain:
                data?.uncertain === true ||
                (data?.uncertainAttachmentIndexes?.length || 0) > 0
                  ? true
                  : undefined,
              createdAt: new Date().toISOString(),
            });
          }
          return { messages: { ...state.messages, [conversationId]: next } };
        });
        return;
      }
      markSent(serverMessage);
      return;
    }

    if (conversationId.startsWith("fb_comment_")) {
      if (msg.attachments && msg.attachments.length > 0) {
        markFailed("Chưa hỗ trợ gửi tệp khi trả lời bình luận nên chưa gửi gì cả. Bỏ tệp đính kèm rồi gửi lại.");
        return;
      }
      const res = await fetch("/api/facebook/comments/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId,
          text: msg.content,
          mode: msg.commentReplyMode || "public",
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { success?: boolean; error?: string; uncertain?: boolean }
        | null;
      if (!res.ok || data?.success === false) {
        const sendError = new Error(data?.error || "Không trả lời được bình luận qua Facebook") as Error & { uncertain?: boolean };
        sendError.uncertain = data?.uncertain === true;
        throw sendError;
      }
      markSent();
      return;
    }

    if (
      conversationId.startsWith("zalo_conv_") ||
      conversationId.startsWith("zalo_group_")
    ) {
      const isGroup = conversationId.startsWith("zalo_group_");
      const threadId = conversationId.replace(/^zalo_(conv|group)_/, "");
      if (msg.attachments && msg.attachments.length > 0) {
        markFailed(
          "Chưa hỗ trợ gửi tệp qua Zalo trong OmniCRM nên chưa gửi gì cả (kể cả nội dung). Bỏ tệp đính kèm rồi gửi lại, hoặc gửi tệp trực tiếp trên Zalo."
        );
        return;
      }
      if (!threadId) {
        markFailed("Không tìm thấy hội thoại Zalo");
        return;
      }
      const res = await fetch("/api/zalo/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId,
          threadType: isGroup ? "group" : "user",
          text: msg.content,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { success?: boolean; error?: string }
        | null;
      if (!res.ok || data?.success === false) {
        throw new Error(data?.error || "Không gửi được tin nhắn qua Zalo");
      }
      markSent();
      return;
    }

    markFailed("Loại hội thoại này chưa hỗ trợ gửi tin trong OmniCRM — tin này chưa được gửi.");
  } catch (e) {
    markFailed(
      e instanceof Error ? e.message : "Lỗi kết nối khi gửi tin",
      Boolean((e as { uncertain?: boolean } | null)?.uncertain)
    );
  }
}

export const useCrmStore = create<CrmStore>((set, get) => ({
  channels: [],
  selectedChannelId: "ALL",
  setSelectedChannelId: (id) => set({ selectedChannelId: id }),
  isLoadingInitialData: false,
  hasLoadedInitialData: false,
  uiError: null,
  clearActionError: () => set({ uiError: null }),

  conversations: [],
  selectedConversationId: "",
  searchQuery: "",
  searchResults: [],
  searchResultsQuery: "",
  isSearchingConversations: false,
  filterTagId: null,
  filterType: "ALL",
  filterKind: "ALL",
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setFilterTagId: (filterTagId) => set({ filterTagId }),
  setFilterType: (filterType) => set({ filterType }),
  setFilterKind: (filterKind) => set({ filterKind }),

  selectConversation: (id) => {
    manuallyUnreadIds.delete(id);
    const readThroughAt = conversationReadThroughMs(
      get().conversations.find((c) => c.id === id)
    );
    if (readThroughAt > 0) locallyReadThrough.set(id, readThroughAt);
    set((state) => {
      const nextConv = state.conversations.find((c) => c.id === id);
      return {
        selectedConversationId: id,
        conversations: state.conversations.map((c) =>
          c.id === id ? { ...c, unreadCount: 0 } : c
        ),
        // Draft POS khoa theo hoi thoai/khach: doi khach khong mang
        // theo mon/ghi chu/dia chi draft cua khach truoc.
        ...switchDraftOrderOwner(
          state,
          draftOrderOwnerKey(id, nextConv?.customerId)
        ),
      };
    });

    // Tai tin cua hoi thoai neu chua co (initial load chi co tin cua hoi
    // thoai moi nhat; cac hoi thoai khac mo len se trong rong neu khong
    // tai). Ham tu chong goi trung lap / goi lai khi da co tin.
    void get().fetchConversationMessages(id);

    // Ghi nhận trạng thái đã đọc xuống server
    void postReadStatus({ conversationId: id, isRead: true, readThroughAt });

    // Tự động phân giải UID & tải Avatar thật khi người dùng bấm xem cuộc hội thoại
    setTimeout(() => {
      const conv = get().conversations.find((c) => c.id === id);
      if (conv && conv.customerId) {
        const cust = get().customers[conv.customerId];
        const hasValidUid = cust?.fbGlobalUid || (conv.customerFbProfileUrl && !conv.customerFbProfileUrl.includes("search/people") && !isPureNumericPsid(conv.customerFbProfileUrl));
        const hasRealAvatar = isRealFbcdnAvatarUrl(conv.customerAvatar);
        if (!hasValidUid || !hasRealAvatar) {
          // Chi thieu avatar (da co UID): chong goi lap, moi hoi thoai
          // nghi 10 phut sau 1 lan goi.
          if (hasValidUid && !hasRealAvatar) {
            const cd = (globalThis as any).__avatarResolveCooldown as Map<string, number> | undefined;
            if (Date.now() - (cd?.get(id) || 0) < 10 * 60 * 1000) return;
            if (!cd) (globalThis as any).__avatarResolveCooldown = new Map<string, number>();
            (globalThis as any).__avatarResolveCooldown.set(id, Date.now());
          }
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

  // Tai tin cua 1 hoi thoai khi bam mo (100 tin moi nhat). Initial load chi
  // co tin cua hoi thoai moi nhat, delta chi co tin moi — neu khong tai
  // o day, cac hoi thoai cu mo len se trong rong ("Chưa có tin nhắn").
  // Chi tai 1 lan/hoi thoai (ke ca khi tra ve 0 tin — hoi thoai that su
  // chua co tin), chong goi trung lap khi dang tai.
  fetchConversationMessages: async (conversationId: string) => {
    if (!conversationId) return;
    const loaded = (globalThis as any).__convMessagesLoaded as Set<string> | undefined;
    const loadedAtMap = (globalThis as any).__convMessagesLoadedAt as
      | Map<string, number>
      | undefined;
    const loadedAt = loadedAtMap?.get(conversationId) || 0;
    const convUpdatedAt = Date.parse(
      String(
        get().conversations.find((c) => c.id === conversationId)?.updatedAt || ""
      )
    );
    // Da tai truoc do nhung hoi thoai vua co cap nhat moi (vd the SPX
    // vua duoc tao o server) thi tai lai; chi bo qua khi ban da tai con
    // moi hon moc cap nhat cua hoi thoai. Cua so 15s chong goi trung
    // khi selectConversation va effect cung kich hoat.
    if (
      loaded?.has(conversationId) &&
      loadedAt > 0 &&
      (Date.now() - loadedAt < 15000 ||
        !Number.isFinite(convUpdatedAt) ||
        convUpdatedAt <= loadedAt)
    ) {
      return;
    }
    const inflight = (globalThis as any).__convMessagesInflight as Set<string> | undefined;
    if (inflight?.has(conversationId)) return;
    // KHONG dung lai khi store da co vai tin: poll delta chi dua tin moi
    // nhat ve (vd hoi thoai Tan Ngoc Lu chi co 2 tin 08:16) nen store co
    // tin khong co nghia da du lich su — phai tai day du thi tin cu moi
    // hien. Chi dung khi da tai day du (co trong __convMessagesLoaded)
    // hoac dang tai.
    if (!inflight) (globalThis as any).__convMessagesInflight = new Set<string>();
    (globalThis as any).__convMessagesInflight.add(conversationId);
    try {
      const res = await fetch(
        `/api/facebook/conversations?conversationId=${encodeURIComponent(conversationId)}`
      );
      const result = await res.json();
      const arr = result?.messages?.[conversationId] as any[] | undefined;
      if (result?.success && arr) {
        set((state) => ({
          // Gop voi tin da co: giu tin dang gui/gui loi, bo ban tam khi
          // ban that da co trong mang tra ve.
          messages: {
            ...state.messages,
            [conversationId]: reconcileMessages(
              state.messages[conversationId] || [],
              arr as Message[]
            ),
          },
        }));
        if (!loaded) (globalThis as any).__convMessagesLoaded = new Set<string>();
        (globalThis as any).__convMessagesLoaded.add(conversationId);
        if (!loadedAtMap) {
          (globalThis as any).__convMessagesLoadedAt = new Map<string, number>();
        }
        (globalThis as any).__convMessagesLoadedAt.set(conversationId, Date.now());
      }
    } catch {
      // Loi mang: khong danh dau da tai de lan bam sau thu lai.
    } finally {
      (globalThis as any).__convMessagesInflight?.delete(conversationId);
    }
  },

  toggleConversationReadStatus: (id, targetStatus) => {
    let isNowRead = false;
    set((state) => {
      const conv = state.conversations.find((c) => c.id === id);
      if (!conv) return state;
      isNowRead = typeof targetStatus === "boolean" ? targetStatus : conv.unreadCount > 0;
      if (isNowRead) {
        manuallyUnreadIds.delete(id);
        const through = conversationReadThroughMs(conv);
        if (through > 0) locallyReadThrough.set(id, through);
      } else {
        manuallyUnreadIds.add(id);
        locallyReadThrough.delete(id);
      }
      return {
        conversations: state.conversations.map((c) =>
          c.id === id ? { ...c, unreadCount: isNowRead ? 0 : 1 } : c
        ),
      };
    });

    void postReadStatus({
      conversationId: id,
      isRead: isNowRead,
      unreadCount: isNowRead ? 0 : 1,
      readThroughAt: conversationReadThroughMs(
        get().conversations.find((c) => c.id === id)
      ),
    });
  },

  markAllConversationsAsRead: async (channelId) => {
    if (!channelId || channelId === "ALL") manuallyUnreadIds.clear();
    else {
      for (const c of get().conversations) {
        if (c.channelId === channelId) manuallyUnreadIds.delete(c.id);
      }
    }
    for (const c of get().conversations) {
      if (!channelId || channelId === "ALL" || c.channelId === channelId) {
        const through = conversationReadThroughMs(c);
        if (through > 0) locallyReadThrough.set(c.id, through);
      }
    }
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
    const key = `${conversationId}:${tagId}`;
    if (pendingTagKeys.has(key)) return;
    const conv = get().conversations.find((c) => c.id === conversationId);
    if (!conv) return;
    const active = !conv.tagIds.includes(tagId);
    const applyTag = (on: boolean) =>
      set((state) => {
        const patch = (c: Conversation): Conversation =>
          c.id === conversationId
            ? {
                ...c,
                tagIds: on
                  ? Array.from(new Set([...c.tagIds, tagId]))
                  : c.tagIds.filter((t) => t !== tagId),
              }
            : c;
        return {
          conversations: state.conversations.map(patch),
          searchResults: state.searchResults.map(patch),
        };
      });
    pendingTagKeys.add(key);
    pendingConvIds.add(conversationId);
    applyTag(active);
    void (async () => {
      try {
        const res = await fetch("/api/facebook/conversations/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversationId, tagId, active }),
        });
        const data = (await res.json().catch(() => null)) as
          | { ok?: boolean; active?: boolean; error?: string }
          | null;
        if (!res.ok || data?.ok !== true) {
          throw new Error(data?.error || "Máy chủ không lưu được thẻ hội thoại");
        }
        if (typeof data.active === "boolean" && data.active !== active) {
          applyTag(data.active);
        }
      } catch (e) {
        applyTag(!active);
        set({
          uiError: `Không ${active ? "gắn" : "gỡ"} được thẻ: ${
            e instanceof Error ? e.message : "lỗi kết nối"
          }. Đã khôi phục trạng thái cũ.`,
        });
      } finally {
        pendingTagKeys.delete(key);
        if (![...pendingTagKeys].some((k) => k.startsWith(`${conversationId}:`)) &&
            !pendingAiKeys.has(conversationId)) {
          pendingConvIds.delete(conversationId);
        }
      }
    })();
  },

  toggleAiAgent: (conversationId) => {
    if (pendingAiKeys.has(conversationId)) return;
    const conv = get().conversations.find((c) => c.id === conversationId);
    if (!conv) return;
    const isAiAgentActive = !conv.isAiActive;
    const applyAi = (on: boolean) =>
      set((state) => {
        const patch = (c: Conversation): Conversation =>
          c.id === conversationId ? { ...c, isAiActive: on } : c;
        return {
          conversations: state.conversations.map(patch),
          searchResults: state.searchResults.map(patch),
        };
      });
    pendingAiKeys.add(conversationId);
    pendingConvIds.add(conversationId);
    applyAi(isAiAgentActive);
    void (async () => {
      try {
        const res = await fetch("/api/facebook/conversations/state", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversationId, isAiAgentActive }),
        });
        const data = (await res.json().catch(() => null)) as
          | { ok?: boolean; isAiAgentActive?: boolean; error?: string }
          | null;
        if (!res.ok || data?.ok !== true) {
          throw new Error(data?.error || "Máy chủ không lưu được trạng thái AI");
        }
        if (
          typeof data.isAiAgentActive === "boolean" &&
          data.isAiAgentActive !== isAiAgentActive
        ) {
          applyAi(data.isAiAgentActive);
        }
      } catch (e) {
        applyAi(!isAiAgentActive);
        set({
          uiError: `Không ${isAiAgentActive ? "bật" : "tắt"} được AI trả lời tự động: ${
            e instanceof Error ? e.message : "lỗi kết nối"
          }. Đã khôi phục trạng thái cũ.`,
        });
      } finally {
        pendingAiKeys.delete(conversationId);
        if (![...pendingTagKeys].some((k) => k.startsWith(`${conversationId}:`))) {
          pendingConvIds.delete(conversationId);
        }
      }
    })();
  },

  isSyncingFacebook: false,
  hasMoreConversations: true,
  isLoadingMoreConversations: false,
  facebookConnectedPage: null,
  avatarBackfill: { status: "idle", scanned: 0, withAvatar: 0, saved: 0, skipped: 0, total: 0, nextBefore: null },

  fetchRealFacebookConversations: async (options?: { isBackgroundPoll?: boolean; forceFull?: boolean; manualSync?: boolean }) => {
    if ((globalThis as any).__isFetchingFacebookConversations) return;
    (globalThis as any).__isFetchingFacebookConversations = true;

    try {
      // Poll delta: gui moc lan truoc len server (chi lay phan doi).
      // Lan dau (chua co moc) hoac sau Dong bo (forceFull) -> lay initial load.
      const useDelta = !options?.forceFull && lastPollAtMs > 0;
      const url = useDelta
        ? `/api/facebook/conversations?poll=true&since=${lastPollAtMs}&sinceId=${encodeURIComponent(lastPollId)}&limit=50`
        : `/api/facebook/conversations?poll=true`;
      const res = await fetch(url);
      const result = await res.json();
      if (result.success) {
        if (result.pageInfo) {
          const prevPage = get().facebookConnectedPage;
          if (!prevPage || prevPage.id !== result.pageInfo.id || prevPage.name !== result.pageInfo.name || prevPage.avatar !== result.pageInfo.avatar) {
            set({ facebookConnectedPage: result.pageInfo });
          }
        }
        // Shape moi (flat) + fallback ve `data` cu.
        const convs = result.conversations ?? result.data?.conversations;
        const msgs = result.messages ?? result.data?.messages;
        const custs = result.customers ?? result.data?.customers;
        const serverTime = result.serverTime || Date.now();
        const deletedIds: string[] = result.deletedConversationIds || [];
        // Initial load tra ve 0 hoi thoai trong khi kho co du lieu thi la
        // doc loi (vd pool Neon ban) — khong xoa danh sach cu, khong tang
        // moc, de lan poll sau lay lai full thay vi delta (delta khong
        // khoi phuc duoc danh sach da bi xoa).
        const emptyInitial = !useDelta && (!convs || convs.length === 0);
        if (convs && !emptyInitial) {
          const currentActiveId = get().selectedConversationId;
          const prevById = new Map(get().conversations.map((c) => [c.id, c]));
          let mergedConversations: any[];
          if (useDelta) {
            // Delta: upsert tung hoi thoai doi vao danh sach cu, sap lai
            // theo lastMessageAt desc; khong thay toan bo (keo mat tin cu).
            const map = new Map<string, any>(get().conversations.map((c) => [c.id, c]));
            for (const c of convs) {
              const prev: any = map.get(c.id);
              map.set(c.id, {
                ...(prev || {}),
                ...c,
                customerAvatar: bestCustomerAvatar(
                  custs?.[c.customerId]?.avatar,
                  c.customerAvatar,
                  prev?.customerAvatar
                ),
                // Tag/AI dang cho server xac nhan: giu ban optimistic,
                // poll chua biet thay doi nay.
                ...(prev && pendingConvIds.has(c.id)
                  ? { tagIds: prev.tagIds, isAiActive: prev.isAiActive }
                  : {}),
                unreadCount:
                  c.id === currentActiveId && !manuallyUnreadIds.has(c.id)
                    ? 0
                    : unreadAfterLocalRead(c, c.unreadCount ?? prev?.unreadCount ?? 0),
              });
            }
            for (const id of deletedIds) map.delete(id);
            mergedConversations = [...map.values()].sort((a: any, b: any) => {
              const ta = new Date(a.lastMessageAt || a.updatedAt || 0).getTime();
              const tb = new Date(b.lastMessageAt || b.updatedAt || 0).getTime();
              if (tb !== ta) return tb - ta;
              // Cung moc lastMessageAt (nhieu hoi thoai import cung gio) ->
              // sap theo id de thu tu on dinh, khop cursor phan trang server.
              return (b.id || "").localeCompare(a.id || "");
            });
          } else {
            // Initial load: thay toan bo danh sach.
            mergedConversations = convs.map((c: any) => {
              const prev = prevById.get(c.id);
              return {
                ...c,
                customerAvatar: bestCustomerAvatar(
                  custs?.[c.customerId]?.avatar,
                  c.customerAvatar,
                  prev?.customerAvatar
                ),
                ...(prev && pendingConvIds.has(c.id)
                  ? { tagIds: prev.tagIds, isAiActive: prev.isAiActive }
                  : {}),
                unreadCount:
                  c.id === currentActiveId && !manuallyUnreadIds.has(c.id)
                    ? 0
                    : unreadAfterLocalRead(c, c.unreadCount ?? prev?.unreadCount ?? 0),
              };
            });
          }
          // Tin nhan: delta thi append tin moi (dedupe theo id);
          // initial load thi thay toan bo tin cua hoi thoai co trong payload.
          const nextMessages: Record<string, any[]> = { ...get().messages };
          if (msgs) {
            for (const [cid, arr] of Object.entries(msgs as Record<string, any[]>)) {
              const existing = nextMessages[cid] || [];
              if (useDelta) {
                const seen = new Set(existing.map((m: any) => m.id));
                const fresh = (arr as any[]).filter((m: any) => !seen.has(m.id));
                // reconcileMessages sap lai theo thoi gian (the SPX co
                // createdAt cu hon tin cuoi) va bo ban tam optimistic khi
                // ban that da ve, giu tin dang gui/gui loi.
                nextMessages[cid] = reconcileMessages(existing, [
                  ...existing.filter((m: any) => !isTempMessage(m)),
                  ...fresh,
                ]);
              } else {
                nextMessages[cid] = reconcileMessages(existing, arr as any[]);
              }
            }
          }
          const isEmptyDelta =
            useDelta &&
            convs.length === 0 &&
            deletedIds.length === 0 &&
            (!msgs || Object.keys(msgs).length === 0) &&
            (!custs || Object.keys(custs).length === 0);
          if (!isEmptyDelta) set((state) => {
            const nextSelectedId =
              state.selectedConversationId &&
              mergedConversations.some((c: any) => c.id === state.selectedConversationId)
                ? state.selectedConversationId
                : mergedConversations[0]?.id || "";
            const nextSelectedConv = mergedConversations.find(
              (c: any) => c.id === nextSelectedId
            );
            return {
            conversations: mergedConversations,
            selectedConversationId: nextSelectedId,
            ...switchDraftOrderOwner(
              state,
              draftOrderOwnerKey(nextSelectedId, nextSelectedConv?.customerId)
            ),
            customers: {
              ...state.customers,
              ...custs,
            },
            messages: nextMessages,
            // Initial load: con them hay khong tuy so tra ve co dat gioi han.
            // Delta: giu nguyen co hien tai (delta chi them/cap nhat).
            hasMoreConversations: useDelta
              ? state.hasMoreConversations
              : typeof result.hasMore === "boolean"
                ? result.hasMore
                : convs.length >= 100,
            };
          });

          // Avatar qua Extension khong phai dong bo Graph/SPX nen khong
          // bi khoa boi AUTO_SYNC_ENABLED: tin realtime ve la quet nho
          // ngay, mo Hop thu la quet 60 gan nhat de thay URL fbcdn het
          // han. Ca hai deu co throttle/cooldown rieng.
          if (convs.length > 0) void resolveAvatarsForFreshConversations(mergedConversations, prevById);
          if (convs.length > 0) void scanCommentIdentities(mergedConversations);

          // Quet avatar danh sach ngay khi tai (ke ca poll/SSE nen):
          // con hoi thoai gan nhat thieu anh that thi tu quet/thu lai,
          // danh sach tu cap nhat khi Extension tra anh, khong can
          // click mo hoi thoai hay F5. Ham tu throttle/chong goi trung.
          const missingTopAvatar = mergedConversations
            .slice(0, 35)
            .some((c: any) => !isRealFbcdnAvatarUrl(c.customerAvatar));
          if (!options?.isBackgroundPoll || missingTopAvatar) {
            void scanTopConversationAvatars(
              result.pageInfo?.id || "1268198526371807",
              Boolean(options?.manualSync)
            );
          }
        }
        // Chi tang moc sau poll thanh cong co du lieu; poll loi hoac
        // initial rong giu moc cu de lan sau lay bu (lay lai full).
        if (!emptyInitial) {
          lastPollAtMs = serverTime;
          lastPollId = typeof result.nextSinceId === "string" ? result.nextSinceId : "";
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
      // Ghi da doc phai xong truoc khi dong bo, tranh dong bo doc trang
      // thai cu va lam hoi thoai vua doc thanh chua doc.
      if (pendingReadStatusPromises.size > 0) {
        await Promise.allSettled([...pendingReadStatusPromises]);
      }
      // Dong bo chia lo: moi request ngan (hoi thoai 40 giay/lo),
      // giao dien tu goi lo tiep theo trong cung 1 lan bam cho toi
      // khi xong. Vercel cat 1 lo thi tien trinh da luu trong DB,
      // bam lai tiep tuc phan con thieu thay vi lam lai tu dau.
      const postPhase = async (phase: string, extra = "") => {
        const r = await fetch(`/api/facebook/conversations?phase=${phase}${extra}`, { method: "POST" });
        return r.json();
      };
      const workerData = await postPhase("worker").catch(() => null);
      let convData: any = null;
      for (let chunk = 0; chunk < 60; chunk++) {
        convData = await postPhase("conversations", chunk === 0 ? "&reset=1" : "");
        if (!convData?.success) break;
        if (convData.busy) {
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }
        if (convData.done) break;
      }
      const commentData = await postPhase("comments").catch(() => null);
      const reconcileData = await postPhase("reconcile").catch(() => null);
      const spxData = await postPhase("spx").catch(() => null);
      const phaseWarnings = [
        ...(Array.isArray(workerData?.syncWarnings) ? workerData.syncWarnings : []),
        ...(Array.isArray(convData?.syncWarnings) ? convData.syncWarnings : []),
        ...(Array.isArray(commentData?.syncWarnings) ? commentData.syncWarnings : []),
        ...(Array.isArray(reconcileData?.syncWarnings) ? reconcileData.syncWarnings : []),
        ...(Array.isArray(spxData?.syncWarnings) ? spxData.syncWarnings : []),
      ];
      const data: any = {
        success: Boolean(convData?.success),
        error: convData?.error,
        count: convData?.conversationSync?.scanned,
        // Chi bao du khi MOI phase du; phase loi/bi bo qua/chua du
        // khong duoc nuot thanh thanh cong.
        syncComplete:
          convData?.syncComplete === true &&
          workerData?.syncComplete === true &&
          commentData?.syncComplete === true &&
          reconcileData?.syncComplete === true &&
          spxData?.syncComplete === true,
        syncWarnings: phaseWarnings,
        spxTracking: spxData?.spxTracking,
        commentCount: commentData?.commentCount,
        newAdComments: commentData?.newAdComments,
        adPosts: commentData?.adPosts,
        ads: commentData?.ads,
        commentWarnings: commentData?.commentWarnings,
        reconcile: reconcileData?.reconcile,
      };
      if (data.success) {
        // Sau Dong bo: lay lai initial load day du (since=0).
        await get().fetchRealFacebookConversations({ forceFull: true, manualSync: true });
        void runCommentIdentityQueueOnce();
        return {
          success: true,
          count: data.count,
          syncComplete: data.syncComplete,
          syncWarning: Array.isArray(data.syncWarnings) ? data.syncWarnings[0] : undefined,
          spxRefreshed: data.spxTracking?.refresh?.refreshed,
          spxFailed: data.spxTracking?.refresh?.failed,
          spxSkipped: data.spxTracking?.skipped,
          commentCount: data.commentCount,
          newAdComments: data.newAdComments,
          adPosts: data.adPosts,
          adsConfigured: data.ads?.configured,
          adsWarning: Array.isArray(data.commentWarnings)
            ? data.commentWarnings[0]
            : undefined,
        };
      } else {
        return { success: false, error: data.error || "Không thể đồng bộ từ Facebook" };
      }
    } catch (e: any) {
      return { success: false, error: e.message || "Lỗi kết nối máy chủ" };
    } finally {
      set({ isSyncingFacebook: false });
    }
  },

  // Tai them 60 hoi thoai cu hon (theo lastMessageAt) khi cuon xuong cuoi
  // danh sach. Chi them vao kho, khong thay danh sach hien co.
  loadMoreConversations: async () => {
    if (get().isLoadingMoreConversations || !get().hasMoreConversations) return;
    const convs = get().conversations;
    if (convs.length === 0) return;
    // Moc cu nhat theo (lastMessageAt, id) — khop thu tu server.
    // Nhieu hoi thoai trung lastMessageAt nen chi dung moc gio se sot.
    let oldest: any = null;
    for (const c of convs as any[]) {
      if (!oldest) {
        oldest = c;
        continue;
      }
      const t = new Date(c.lastMessageAt || c.updatedAt || 0).getTime();
      const ot = new Date(oldest.lastMessageAt || oldest.updatedAt || 0).getTime();
      if (t < ot || (t === ot && (c.id || "") < (oldest.id || ""))) oldest = c;
    }
    if (!oldest) return;
    const oldestMs = new Date(oldest.lastMessageAt || oldest.updatedAt || 0).getTime();
    const oldestId = oldest.id || "";
    if (!oldestMs) return;
    set({ isLoadingMoreConversations: true });
    try {
      const res = await fetch(
        `/api/facebook/conversations?before=${oldestMs}&beforeId=${encodeURIComponent(oldestId)}&limit=60`
      );
      const result = await res.json();
      if (result.success) {
        const newConvs = (result.conversations ?? result.data?.conversations ?? []) as any[];
        const newCusts = (result.customers ?? result.data?.customers ?? {}) as Record<string, any>;
        const map = new Map<string, any>(get().conversations.map((c: any) => [c.id, c]));
        for (const c of newConvs) {
          const prev: any = map.get(c.id);
          map.set(c.id, {
            ...(prev || {}),
            ...c,
            customerAvatar: bestCustomerAvatar(
              newCusts?.[c.customerId]?.avatar,
              c.customerAvatar,
              prev?.customerAvatar
            ),
          });
        }
        const merged = [...map.values()].sort((a: any, b: any) => {
          const ta = new Date(a.lastMessageAt || a.updatedAt || 0).getTime();
          const tb = new Date(b.lastMessageAt || b.updatedAt || 0).getTime();
          if (tb !== ta) return tb - ta;
          return (b.id || "").localeCompare(a.id || "");
        });
        set((state) => ({
          conversations: merged,
          customers: { ...state.customers, ...newCusts },
          hasMoreConversations:
            newConvs.length === 0
              ? false
              : typeof result.hasMore === "boolean"
                ? result.hasMore
                : newConvs.length >= 60,
          isLoadingMoreConversations: false,
        }));
      } else {
        set({ isLoadingMoreConversations: false });
      }
    } catch (e) {
      console.error("Lỗi tải thêm hội thoại:", e);
      set({ isLoadingMoreConversations: false });
    }
  },

  // Tim kiem hoi thoai tren server: tim ca hoi thoai chua tai (vd don
  // ngay 04-05/12) va hoi thoai binh luan cua nguoi binh luan thu 2 tro
  // di (SDT nam trong tin nhan, khong nam tren khach bai viet). Ket qua
  // luu rieng vao searchResults; dong thoi gop vao danh sach chinh
  // (upsert theo id) de bam mo hoi thoai tu ket qua tim hoat dong nhu
  // hoi thoai da tai. Khong dong den moc poll.
  searchConversationsRemote: async (q: string) => {
    const query = (q || "").trim();
    if (!query) {
      set({ searchResults: [], searchResultsQuery: "", isSearchingConversations: false });
      return;
    }
    if (get().searchResultsQuery === query) return;
    set({ isSearchingConversations: true });
    try {
      const res = await fetch(`/api/facebook/conversations?search=${encodeURIComponent(query)}`);
      const result = await res.json();
      if (result.success) {
        const convs = (result.conversations ?? result.data?.conversations ?? []) as any[];
        const custs = (result.customers ?? result.data?.customers ?? {}) as Record<string, any>;
        set((state) => {
          const map = new Map<string, any>(state.conversations.map((c: any) => [c.id, c]));
          for (const c of convs) {
            const prev: any = map.get(c.id);
            map.set(c.id, {
              ...(prev || {}),
              ...c,
              customerAvatar: bestCustomerAvatar(
                custs?.[c.customerId]?.avatar,
                c.customerAvatar,
                prev?.customerAvatar
              ),
              unreadCount: unreadAfterLocalRead(c, c.unreadCount ?? prev?.unreadCount ?? 0),
            });
          }
          const merged = [...map.values()].sort((a: any, b: any) => {
            const ta = new Date(a.lastMessageAt || a.updatedAt || 0).getTime();
            const tb = new Date(b.lastMessageAt || b.updatedAt || 0).getTime();
            if (tb !== ta) return tb - ta;
            return (b.id || "").localeCompare(a.id || "");
          });
          return {
            conversations: merged,
            searchResults: convs.map((c: any) => ({
              ...c,
              customerAvatar: bestCustomerAvatar(
                custs?.[c.customerId]?.avatar,
                c.customerAvatar,
                state.conversations.find((x: any) => x.id === c.id)?.customerAvatar
              ),
              unreadCount: unreadAfterLocalRead(c, c.unreadCount ?? 0),
            })),
            searchResultsQuery: query,
            isSearchingConversations: false,
            customers: { ...state.customers, ...custs },
          };
        });
      } else {
        set({ searchResults: [], searchResultsQuery: query, isSearchingConversations: false });
      }
    } catch (e) {
      console.error("Lỗi tìm kiếm hội thoại:", e);
      set({ searchResults: [], searchResultsQuery: query, isSearchingConversations: false });
    }
  },

  clearConversationSearch: () => {
    set({ searchResults: [], searchResultsQuery: "", isSearchingConversations: false });
  },

  // Quet avatar hang loat (backfill) qua Extension: chay theo tung trang 50,
  // luu ngay sau moi trang, nghi 2.5s giua cac trang de tranh don dap.
  // TU DONG chay ngam khi mo Hop thu (khong nut, khong thanh tien do):
  // chua xong thi chay tiep tu nextBefore, xong roi thi dung han.
  startAvatarBackfill: async () => {
    const st = get();
    if (st.avatarBackfill.status === "running") return;
    if (st.avatarBackfill.status === "done") return;
    if (!(await ensureHelperExtensionActive())) {
      set((s) => ({
        avatarBackfill: { ...s.avatarBackfill, status: "error", error: "Mở app trong Edge (đã cài Extension FB CRM) để quét avatar." },
      }));
      return;
    }
    const pageId = st.facebookConnectedPage?.id || "1268198526371807";
    const resume = st.avatarBackfill.nextBefore != null && st.avatarBackfill.status !== "idle";
    const startBefore = resume ? st.avatarBackfill.nextBefore : null;
    const resumeBase = resume ? st.avatarBackfill.scanned : 0;
    const baseCounts = resume
      ? { withAvatar: st.avatarBackfill.withAvatar, saved: st.avatarBackfill.saved, skipped: st.avatarBackfill.skipped }
      : { withAvatar: 0, saved: 0, skipped: 0 };
    set({
      avatarBackfill: {
        status: "running",
        scanned: resumeBase,
        withAvatar: baseCounts.withAvatar,
        saved: baseCounts.saved,
        skipped: baseCounts.skipped,
        total: st.conversations.length || 0,
        nextBefore: startBefore,
        error: undefined,
      },
    });
    (globalThis as any).__avatarBackfillStop = false;

    // Luu 1 trang: POST xuong server (backfill: true) roi cap nhat store.
    // Tra null khi server luu that bai.
    const savePage = async (threads: any[], scannedTotal: number, nextBefore: number | null): Promise<{ saved: number; skipped: number } | null> => {
      if (!Array.isArray(threads) || threads.length === 0) return { saved: 0, skipped: 0 };
      const data = await saveBatchAvatarsAndApply(pageId, threads, {
        backfill: true,
        scanned: scannedTotal,
        nextBefore,
        total: get().avatarBackfill.total || 0,
      });
      if (!data) return null;
      return { saved: data.savedAvatarCount ?? 0, skipped: data.skippedRealAvatar ?? 0 };
    };

    // Chuoi luu tuan tu: cac tin PROGRESS den don dap, tranh 2 POST cung ghi file tich luy.
    let saveChain: Promise<void> = Promise.resolve();
    const runOnce = async (before: number | null): Promise<{ threads: any[]; gotProgress: boolean }> => {
      let gotProgress = false;
      const threads = await batchGetGlobalIdsViaExtension({
        pageId,
        maxThreadCount: 2000,
        pageDelayMs: 2500,
        before,
        timeoutMs: 60000,
        rejectOnTimeout: true,
        rejectOnFailure: true,
        onProgress: (p: BatchProgress) => {
          if ((globalThis as any).__avatarBackfillStop) return;
          gotProgress = true;
          const scannedTotal = resumeBase + p.scanned;
          saveChain = saveChain
            .then(async () => {
              if ((globalThis as any).__avatarBackfillStop) return;
              const r = await savePage(p.threads, scannedTotal, p.nextBefore);
              if (r === null) {
                (globalThis as any).__avatarBackfillStop = true;
                try { cancelBatchViaExtension(pageId); } catch {}
                set((s) => ({
                  avatarBackfill: { ...s.avatarBackfill, status: "error", error: "Không lưu được xuống server — kiểm tra lại rồi bấm Tiếp tục." },
                }));
                return;
              }
              const pageWithAvatar = (p.threads || []).filter((t: any) => isRealFbcdnAvatarUrl(t.avatarUrl)).length;
              set((s) => ({
                avatarBackfill: {
                  ...s.avatarBackfill,
                  scanned: scannedTotal,
                  withAvatar: s.avatarBackfill.withAvatar + pageWithAvatar,
                  saved: s.avatarBackfill.saved + r.saved,
                  skipped: s.avatarBackfill.skipped + r.skipped,
                  nextBefore: p.nextBefore,
                },
              }));
            })
            .catch(() => {});
        },
      });
      return { threads: Array.isArray(threads) ? threads : [], gotProgress };
    };

    const markDoneOnServer = async () => {
      try {
        await fetch("/api/facebook/batch-save-profiles", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ updates: [], backfill: true, done: true }),
        });
      } catch {}
    };

    let threads: any[] = [];
    let gotProgress = false;
    let runFailed = false;
    try {
      ({ threads, gotProgress } = await runOnce(startBefore));
    } catch {
      runFailed = true;
    }
    if (runFailed && !gotProgress && !(globalThis as any).__avatarBackfillStop) {
      // Co the auto-scan 60 dang giu khoa Extension: doi 3s roi thu lai 1 lan.
      await new Promise((r) => setTimeout(r, 3000));
      if (!(globalThis as any).__avatarBackfillStop) {
        try {
          ({ threads, gotProgress } = await runOnce(startBefore));
          runFailed = false;
        } catch {
          runFailed = true;
        }
      }
    }
    // Doi chuoi luu chay xong het cac trang roi moi ket luan.
    await saveChain;
    if ((globalThis as any).__avatarBackfillStop) {
      set((s) => ({
        avatarBackfill: { ...s.avatarBackfill, status: s.avatarBackfill.status === "error" ? "error" : "stopped" },
      }));
      return;
    }
    if (runFailed) {
      set((s) => ({
        avatarBackfill: {
          ...s.avatarBackfill,
          status: "error",
          error: gotProgress
            ? "Extension dừng giữa chừng (lỗi Facebook) — đã lưu các trang xong, bấm Tiếp tục để chạy tiếp."
            : "Không nhận được dữ liệu từ Extension — reload Extension trên Edge rồi thử lại.",
        },
      }));
      return;
    }
    if (!gotProgress && threads.length > 0) {
      // Extension cu (khong gui PROGRESS): dung SUCCESS lam fallback, luu 1 lan.
      const r = await savePage(threads, threads.length, null);
      if (r === null) {
        set((s) => ({ avatarBackfill: { ...s.avatarBackfill, status: "error", error: "Không lưu được xuống server." } }));
        return;
      }
      const withAv = threads.filter((t: any) => isRealFbcdnAvatarUrl(t.avatarUrl)).length;
      set((s) => ({
        avatarBackfill: {
          ...s.avatarBackfill,
          scanned: threads.length,
          withAvatar: s.avatarBackfill.withAvatar + withAv,
          saved: s.avatarBackfill.saved + r.saved,
          skipped: s.avatarBackfill.skipped + r.skipped,
          status: "done",
          nextBefore: null,
        },
      }));
      await markDoneOnServer();
      return;
    }
    if (!gotProgress) {
      set((s) => ({
        avatarBackfill: { ...s.avatarBackfill, status: "error", error: "Không nhận được dữ liệu từ Extension — reload Extension trên Edge rồi thử lại." },
      }));
      return;
    }
    set((s) => ({ avatarBackfill: { ...s.avatarBackfill, status: "done", nextBefore: null } }));
    await markDoneOnServer();
  },

  stopAvatarBackfill: () => {
    const st = get();
    if (st.avatarBackfill.status !== "running") return;
    (globalThis as any).__avatarBackfillStop = true;
    try {
      cancelBatchViaExtension(st.facebookConnectedPage?.id || "1268198526371807");
    } catch {}
    set((s) => ({ avatarBackfill: { ...s.avatarBackfill, status: "stopped" } }));
  },

  refreshAvatarBackfillState: async () => {
    try {
      const res = await fetch("/api/facebook/batch-save-profiles");
      const data = await res.json().catch(() => ({}));
      if (!data || !data.ok || !data.backfill) return;
      const b = data.backfill;
      const totalConvs = data.totals?.totalConversations ?? 0;
      set((s) => {
        if (s.avatarBackfill.status === "running") return s;
        return {
          avatarBackfill: {
            ...s.avatarBackfill,
            status: b.done ? "done" : "stopped",
            scanned: Math.min(b.scannedTotal ?? s.avatarBackfill.scanned, totalConvs || Infinity),
            saved: b.savedTotal ?? s.avatarBackfill.saved,
            skipped: b.skippedTotal ?? s.avatarBackfill.skipped,
            withAvatar: b.withAvatarTotal ?? s.avatarBackfill.withAvatar,
            total: totalConvs || s.avatarBackfill.total,
            nextBefore: b.nextBefore ?? null,
          },
        };
      });
    } catch {
      // Ignore
    }
  },

  messages: {},
  conversationDrafts: {},
  setConversationDraft: (conversationId, patch) => {
    if (!conversationId) return;
    set((state) => ({
      conversationDrafts: {
        ...state.conversationDrafts,
        [conversationId]: {
          ...(state.conversationDrafts[conversationId] || EMPTY_CONVERSATION_DRAFT),
          ...patch,
        },
      },
    }));
  },
  clearConversationDraft: (conversationId) => {
    set((state) => {
      if (!state.conversationDrafts[conversationId]) return state;
      const next = { ...state.conversationDrafts };
      delete next[conversationId];
      return { conversationDrafts: next };
    });
  },
  sendMessage: (conversationId, content, attachments, options) => {
    if (!content.trim() && (!attachments || attachments.length === 0)) return false;
    // Chan ngay tu dau voi hoi thoai binh luan/loai chua ho tro: khong
    // tao tin optimistic roi danh dau da gui gia. Tra false de UI giu
    // nguyen draft cua hoi thoai nay.
    const targetConv = get().conversations.find((c) => c.id === conversationId);
    const isCommentConv =
      targetConv?.kind === "comment" ||
      targetConv?.sourceKind === "comment" ||
      targetConv?.sourceKind === "ad_comment" ||
      targetConv?.sourceKind === "dark_post_comment" ||
      conversationId.startsWith("fb_comment_");
    const isSupportedConv =
      conversationId.startsWith("fb_conv_") ||
      conversationId.startsWith("fb_comment_") ||
      conversationId.startsWith("zalo_conv_") ||
      conversationId.startsWith("zalo_group_");
    if (!isSupportedConv) {
      set({ uiError: "Loại hội thoại này chưa hỗ trợ gửi tin trong OmniCRM — tin chưa được gửi." });
      return false;
    }
    if (isCommentConv && attachments && attachments.length > 0) {
      set({ uiError: "Chưa hỗ trợ gửi tệp khi trả lời bình luận. Bỏ tệp đính kèm rồi gửi lại." });
      return false;
    }
    if (
      (conversationId.startsWith("zalo_conv_") ||
        conversationId.startsWith("zalo_group_")) &&
      attachments &&
      attachments.length > 0
    ) {
      set({
        uiError:
          "Chưa hỗ trợ gửi tệp qua Zalo trong OmniCRM nên chưa gửi gì cả. Bỏ tệp đính kèm rồi gửi lại.",
      });
      return false;
    }
    if (options?.replyTo) {
      const quoted = (get().messages[conversationId] || []).find(
        (m) => m.id === options.replyTo?.messageId
      );
      if (
        !conversationId.startsWith("fb_conv_") ||
        !quoted ||
        quoted.senderType !== "CUSTOMER" ||
        !quoted.externalMsgId ||
        quoted.externalMsgId !== options.replyTo.externalMsgId
      ) {
        set({
          uiError:
            "Tin cần trích dẫn không còn thuộc hội thoại này nên chưa gửi. Bỏ trích dẫn hoặc chọn lại tin của khách.",
        });
        return false;
      }
    }
    // Chong gui trung (double-click / Enter lap): cung hoi thoai + cung
    // noi dung dang gui thi bo qua lan sau cho toi khi lan truoc xong.
    const alreadySending = (get().messages[conversationId] || []).some(
      (m) =>
        m.sendStatus === "sending" &&
        m.content === content.trim() &&
        m.replyTo?.externalMsgId === options?.replyTo?.externalMsgId &&
        (m.attachments?.length || 0) === (attachments?.length || 0)
    );
    if (alreadySending) return false;

    const phones = extractPhonesFromText(content);
    let snippetText = content.trim();
    if (!snippetText && attachments && attachments.length > 0) {
      const firstType = attachments[0].type;
      snippetText = firstType === "STICKER" ? "[Nhãn dán]" : firstType === "IMAGE" ? "[Hình ảnh]" : firstType === "VIDEO" ? "[Video]" : firstType === "AUDIO" ? "[Tin nhắn thoại]" : "[Tệp đính kèm]";
    }

    const now = new Date();
    const newMsg: Message = {
      id: `msg-temp-${now.getTime()}-${++tempMessageCounter}`,
      conversationId,
      senderType: "AGENT",
      senderName: "Sale",
      content: content.trim(),
      attachments: attachments && attachments.length > 0 ? attachments : undefined,
      timestamp: messageTimeFormatter.format(now),
      createdAt: now.toISOString(),
      detectedPhones: phones.length > 0 ? phones : undefined,
      sendStatus: "sending",
      replyTo: options?.replyTo,
      sendAsHumanAgent: options?.asHumanAgent === true ? true : undefined,
      commentReplyMode: options?.commentReplyMode,
    };

    // Optimistic: hien ngay trong khung chat (khong cho poll/server).
    set((state) => ({
      messages: {
        ...state.messages,
        [conversationId]: [...(state.messages[conversationId] || []), newMsg],
      },
      conversations: state.conversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              snippet: snippetText,
              lastMessageTime: newMsg.timestamp,
              hasPhone: c.hasPhone || phones.length > 0,
              unreadCount: 0,
            }
          : c
      ),
    }));

    // Tach dia chi trong tin: parser nang (JSON dia gioi) nen tai lazy,
    // khong chan hien thi optimistic. Chi tach khi tin co dau hieu dia chi.
    if (content.trim().length >= 10 && /[,/]/.test(content)) {
      void import("@/lib/vietnameseAddressParser")
        .then(({ parseVietnameseAddress }) => {
          const parsedAddress = parseVietnameseAddress(content);
          if (!parsedAddress) return;
          set((state) => ({
            messages: {
              ...state.messages,
              [conversationId]: (state.messages[conversationId] || []).map((m) =>
                m.id === newMsg.id
                  ? {
                      ...m,
                      detectedAddress: {
                        original: parsedAddress.original,
                        parsed: {
                          detail: parsedAddress.detail,
                          ward: parsedAddress.ward,
                          district: parsedAddress.district,
                          province: parsedAddress.province,
                        },
                        fullText: parsedAddress.fullText,
                      },
                    }
                  : m
              ),
            },
          }));
        })
        .catch(() => {});
    }

    void deliverMessage(set, get, conversationId, newMsg.id);
    return true;
  },

  retrySendMessage: (conversationId, messageId) => {
    const msg = (get().messages[conversationId] || []).find((m) => m.id === messageId);
    if (!msg || msg.sendStatus === "sending" || msg.sendUncertain) return;
    set((state) => ({
      messages: {
        ...state.messages,
        [conversationId]: (state.messages[conversationId] || []).map((m) =>
          m.id === messageId
            ? { ...m, sendStatus: "sending" as const, sendError: undefined, sendUncertain: undefined }
            : m
        ),
      },
    }));
    void deliverMessage(set, get, conversationId, messageId);
  },

  toggleMessageReaction: (conversationId, messageId, emoji) => {
    const key = `${conversationId}:${messageId}`;
    if (pendingReactionKeys.has(key)) return;
    const msg = (get().messages[conversationId] || []).find((m) => m.id === messageId);
    if (!msg) return;
    const previousReactions = msg.reactions;
    const alreadyReacted = (previousReactions || []).some((r) => r.emoji === emoji);
    // Hop dong worker A: emoji=null de go reaction.
    const nextEmoji: string | null = alreadyReacted ? null : emoji;
    const applyReactions = (reactions: Message["reactions"]) =>
      set((state) => ({
        messages: {
          ...state.messages,
          [conversationId]: (state.messages[conversationId] || []).map((m) =>
            m.id === messageId ? { ...m, reactions } : m
          ),
        },
      }));
    const optimistic = alreadyReacted
      ? (previousReactions || []).filter((r) => r.emoji !== emoji)
      : [...(previousReactions || []), { emoji, count: 1, users: ["Bạn"] }];
    pendingReactionKeys.add(key);
    applyReactions(optimistic.length > 0 ? optimistic : undefined);
    void (async () => {
      try {
        const res = await fetch("/api/facebook/messages/reaction", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId, emoji: nextEmoji }),
        });
        const data = (await res.json().catch(() => null)) as
          | {
              ok?: boolean;
              reactions?: Array<{ emoji: string; count: number; users: string[] }>;
              error?: string;
            }
          | null;
        if (!res.ok || data?.ok !== true) {
          throw new Error(data?.error || "Máy chủ không lưu được cảm xúc");
        }
        if (Array.isArray(data.reactions)) {
          applyReactions(data.reactions.length > 0 ? data.reactions : undefined);
        }
      } catch (e) {
        applyReactions(previousReactions);
        set({
          uiError: `Không thả được cảm xúc: ${
            e instanceof Error ? e.message : "lỗi kết nối"
          }. Đã khôi phục trạng thái cũ.`,
        });
      } finally {
        pendingReactionKeys.delete(key);
      }
    })();
  },

  quickReplies: [],
  isQuickReplyAutoSend: false,
  setIsQuickReplyAutoSend: (isQuickReplyAutoSend) => set({ isQuickReplyAutoSend }),
  isQuickReplySlashEnabled: true,
  setIsQuickReplySlashEnabled: (isQuickReplySlashEnabled) =>
    set({ isQuickReplySlashEnabled }),
  fetchQuickReplies: () =>
    dedupeInflight("quick-replies", async () => {
      try {
        const res = await fetch("/api/quick-replies");
        const data = await res.json();
        if (data.success && Array.isArray(data.data)) {
          set({ quickReplies: data.data });
        }
      } catch (e) {
        console.error("Lỗi tải mẫu trả lời nhanh:", e);
      }
    }),
  addQuickReply: async (reply) => {
    try {
      const res = await fetch("/api/quick-replies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ADD", reply }),
      });
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.data)) {
        set({ quickReplies: data.data });
        return { ok: true };
      }
      return { ok: false, error: data?.error || "Không thêm được mẫu trả lời nhanh" };
    } catch (e) {
      console.error("Lỗi thêm mẫu trả lời nhanh:", e);
      return { ok: false, error: "Không thêm được mẫu trả lời nhanh (lỗi kết nối)" };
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
      if (res.ok && data.success && Array.isArray(data.data)) {
        set({ quickReplies: data.data });
        return { ok: true };
      }
      return { ok: false, error: data?.error || "Không sửa được mẫu trả lời nhanh" };
    } catch (e) {
      console.error("Lỗi sửa mẫu trả lời nhanh:", e);
      return { ok: false, error: "Không sửa được mẫu trả lời nhanh (lỗi kết nối)" };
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
      if (res.ok && data.success && Array.isArray(data.data)) {
        set({ quickReplies: data.data });
        return { ok: true };
      }
      return { ok: false, error: data?.error || "Không xóa được mẫu trả lời nhanh" };
    } catch (e) {
      console.error("Lỗi xóa mẫu trả lời nhanh:", e);
      return { ok: false, error: "Không xóa được mẫu trả lời nhanh (lỗi kết nối)" };
    }
  },

  // The Tag (the hoi thoai) — luu o Neon (bang Tag), dung chung API /api/tags.
  fetchTags: () =>
    dedupeInflight("tags", async () => {
      try {
        const res = await fetch("/api/tags");
        const data = await res.json();
        if (data.success && Array.isArray(data.data)) {
          set({ tags: data.data });
        }
      } catch (e) {
        console.error("Lỗi tải thẻ tag:", e);
      }
    }),
  addTag: async (tag) => {
    try {
      const res = await fetch("/api/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ADD", name: tag.name, color: tag.color }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        set({ tags: data.data });
        return { ok: true };
      }
      return { ok: false, error: data.error || "Không thêm được thẻ" };
    } catch (e) {
      console.error("Lỗi thêm thẻ tag:", e);
      return { ok: false, error: "Không thêm được thẻ" };
    }
  },
  updateTag: async (tag) => {
    try {
      const res = await fetch("/api/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "UPDATE", id: tag.id, name: tag.name, color: tag.color }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        set({ tags: data.data });
        return { ok: true };
      }
      return { ok: false, error: data.error || "Không sửa được thẻ" };
    } catch (e) {
      console.error("Lỗi sửa thẻ tag:", e);
      return { ok: false, error: "Không sửa được thẻ" };
    }
  },
  deleteTag: async (id) => {
    try {
      const res = await fetch("/api/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DELETE", id }),
      });
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.data)) {
        // Xoa the khoi danh sach + go the khoi cac hoi thoai dang mo (server
        // da xoa dong ConversationTag nho onDelete: Cascade).
        set((state) => ({
          tags: data.data,
          conversations: state.conversations.map((conv) => ({
            ...conv,
            tagIds: conv.tagIds.filter((t) => t !== id),
          })),
        }));
        return { ok: true };
      }
      return { ok: false, error: data?.error || "Không xóa được thẻ" };
    } catch (e) {
      console.error("Lỗi xóa thẻ tag:", e);
      return { ok: false, error: "Không xóa được thẻ (lỗi kết nối)" };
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

  resolveCustomerFacebookProfile: async (params) => {
    try {
      const currentCust = params.customerId ? get().customers[params.customerId] : null;
      // Chi bo qua khi da co link hop le VA da co anh that: neu thieu anh
      // thi van goi Extension de lay avatar (duong don le).
      if (
        currentCust?.fbProfileUrl &&
        !currentCust.fbProfileUrl.includes("search/people") &&
        !isPureNumericPsid(currentCust.fbProfileUrl) &&
        isRealFbcdnAvatarUrl(currentCust.avatar)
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
            // 02/12: KHONG gan avatar graph picture nua — URL do Meta chi
            // tra bong xam mac dinh. Chi luu profileUrl + fbGlobalUid.
            set((state) => {
              const cust = state.customers[params.customerId];
              if (cust) {
                cust.fbProfileUrl = extRes.profileUrl;
                if (extRes.globalUid) cust.fbGlobalUid = extRes.globalUid;
                if (isRealFbcdnAvatarUrl(extRes.avatarUrl)) cust.avatar = extRes.avatarUrl;
              }
              const convs = state.conversations.map((c) =>
                c.customerId === params.customerId
                  ? {
                      ...c,
                      customerFbProfileUrl: extRes.profileUrl,
                      ...(isRealFbcdnAvatarUrl(extRes.avatarUrl)
                        ? { customerAvatar: extRes.avatarUrl }
                        : {}),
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
                avatarUrl: extRes.avatarUrl,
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
        // 02/12: backend tra ve globalUid thi chi luu UID, KHONG gan anh
        // graph picture nua (Meta chi tra bong xam mac dinh).
        set((state) => {
          const cust = state.customers[params.customerId];
          if (cust) {
            cust.fbProfileUrl = data.profileUrl;
            if (data.globalUid) cust.fbGlobalUid = data.globalUid;
          }
          const convs = state.conversations.map((c) =>
            c.customerId === params.customerId
              ? {
                  ...c,
                  customerFbProfileUrl: data.profileUrl,
                }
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
  ordersSummary: null,
  ordersPageItems: [],
  ordersPageMeta: {
    page: 1,
    pageSize: 50,
    total: 0,
    counts: {},
    summary: null,
    isLoading: false,
    error: null,
  },
  ordersById: {},

  fetchWarehouses: () =>
    dedupeInflight("warehouses", async () => {
      try {
        const res = await fetch("/api/warehouses");
        const json = await res.json();
        if (json.success) {
          const warehouses = Array.isArray(json.data) ? json.data : [];
          const fallback = warehouses.find((w: Warehouse) => w.isDefault) || warehouses[0];
          set((state) => ({
            warehouses,
            draftOrder: {
              ...state.draftOrder,
              warehouseId: warehouses.some((w: Warehouse) => w.id === state.draftOrder.warehouseId)
                ? state.draftOrder.warehouseId
                : fallback?.id || "",
            },
          }));
        }
      } catch (e) {
        console.error("Lỗi tải kho hàng:", e);
      }
    }),

  createWarehouse: async (data) => {
    try {
      const res = await fetch("/api/warehouses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const json = await res.json().catch(() => ({}));
      if (json.success) {
        await get().fetchWarehouses();
        return json.data;
      }
      throw new Error(json.error || "Không tạo được kho hàng");
    } catch (e) {
      console.error("Lỗi tạo kho hàng:", e);
      throw e;
    }
  },

  updateWarehouse: async (id, data) => {
    try {
      const res = await fetch("/api/warehouses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...data }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) return { ok: false, error: json.error || "Không sửa được kho hàng" };
      await get().fetchWarehouses();
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e?.message || "Không sửa được kho hàng" };
    }
  },

  deleteWarehouse: async (id) => {
    try {
      const res = await fetch(`/api/warehouses?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) return { ok: false, error: json.error || "Không xóa được kho hàng" };
      await get().fetchWarehouses();
      return { ok: true, newDefault: json.newDefault || null };
    } catch (e: any) {
      return { ok: false, error: e?.message || "Không xóa được kho hàng" };
    }
  },

  fetchProducts: () =>
    dedupeInflight("products", async () => {
      try {
        const res = await fetch("/api/products");
        const json = await res.json();
        if (json.success) set({ products: json.data });
      } catch (e) {
        console.error("Lỗi tải sản phẩm:", e);
      }
    }),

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
      // Tra loi loi ro rang ve cho UI hien (vd: san pham da co trong don hang).
      return json.error || "Xóa sản phẩm thất bại";
    } catch (e) {
      console.error("Lỗi xóa sản phẩm:", e);
      return "Không kết nối được máy chủ, thử lại sau";
    }
  },

  // Danh sach day du (chi trang that su can tung don, vd khach hang):
  // doc theo trang 200 don/trang cho den het, vi GET /api/orders
  // khong tham so nay chi tra trang mac dinh. Dashboard/bao cao dung
  // fetchOrdersSummary, khong dung ham nay.
  fetchOrders: () =>
    dedupeInflight("orders-all", async () => {
      try {
        const list: Order[] = [];
        let page = 1;
        let total = Number.POSITIVE_INFINITY;
        while (list.length < total && page <= 1000) {
          const res = await fetch(`/api/orders?page=${page}&pageSize=200`);
          const json = await res.json().catch(() => null);
          if (!res.ok || !json?.success || !Array.isArray(json.data)) {
            throw new Error(json?.error || "Không tải được đơn hàng");
          }
          list.push(...(json.data as Order[]));
          total =
            typeof json.meta?.total === "number" ? json.meta.total : list.length;
          if (json.data.length === 0) break;
          page += 1;
        }
        set((state) => ({
          orders: list,
          ordersById: upsertOrdersIntoCache(state.ordersById, list),
          ordersPageItems: state.ordersPageItems.map(
            (o) => list.find((x) => x.id === o.id) || o
          ),
        }));
      } catch (e) {
        console.error("Lỗi tải đơn hàng:", e);
      }
    }),

  fetchOrdersSummary: async (params = {}) => {
    try {
      const query = new URLSearchParams();
      if (params.dateFrom) query.set("dateFrom", params.dateFrom);
      if (params.dateTo) query.set("dateTo", params.dateTo);
      if (params.recentLimit !== undefined) {
        query.set("recentLimit", String(params.recentLimit));
      }
      const suffix = query.toString() ? `?${query.toString()}` : "";
      const res = await fetch(`/api/orders/summary${suffix}`);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json.data) {
        throw new Error(json?.error || "Không tải được tổng hợp đơn hàng");
      }
      const data = json.data as OrdersSummaryData;
      set({ ordersSummary: data });
      return data;
    } catch (e) {
      console.error("Lỗi tải tổng hợp đơn hàng:", e);
      return null;
    }
  },

  // Pagination/search/filter phia server (hop dong worker B). Tuong
  // thich nguoc: backend cu chua co metadata thi data la toan bo danh
  // sach, client tu cat trang + tinh counts/summary de UI van dung.
  fetchOrdersPage: async (params = {}, options) => {
    const page = Math.max(1, params.page || 1);
    const pageSize = Math.min(200, Math.max(1, params.pageSize || 50));
    const query = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    if (params.q?.trim()) query.set("q", params.q.trim());
    if (params.status && params.status !== "ALL") query.set("status", params.status);
    if (params.dateFrom) query.set("dateFrom", params.dateFrom);
    if (params.dateTo) query.set("dateTo", params.dateTo);
    if (params.channelId) query.set("channelId", params.channelId);
    if (params.warehouseId) query.set("warehouseId", params.warehouseId);

    const mergeOnly = options?.mergeOnly === true;
    const seq = mergeOnly ? 0 : ++ordersPageRequestSeq;
    if (!mergeOnly) {
      lastOrdersPageParams = { ...params, page, pageSize };
      set((state) => ({
        ordersPageMeta: { ...state.ordersPageMeta, isLoading: true, error: null },
      }));
    }
    try {
      const res = await fetch(`/api/orders?${query.toString()}`);
      const json = (await res.json().catch(() => null)) as
        | {
            success?: boolean;
            data?: Order[];
            total?: number;
            counts?: Record<string, number>;
            summary?: Record<string, number>;
            meta?: {
              total?: number;
              counts?: Record<string, number>;
              countsByStatus?: Record<string, number>;
              summary?: Record<string, number>;
            };
            pagination?: { total?: number };
            error?: string;
          }
        | null;
      if (!res.ok || !json?.success || !Array.isArray(json.data)) {
        throw new Error(json?.error || "Không tải được danh sách đơn hàng");
      }
      const serverTotal =
        json.total ?? json.meta?.total ?? json.pagination?.total;
      let items = json.data;
      let total = typeof serverTotal === "number" ? serverTotal : items.length;
      let counts =
        json.counts ?? json.meta?.counts ?? json.meta?.countsByStatus ?? null;
      const rawSummary = json.summary ?? json.meta?.summary ?? null;
      let summary = rawSummary
        ? {
            ...rawSummary,
            codTotal: rawSummary.codTotal ?? rawSummary.codAmount ?? 0,
            prepaidTotal:
              rawSummary.prepaidTotal ?? rawSummary.transferAmount ?? 0,
            shippingTotal:
              rawSummary.shippingTotal ?? rawSummary.shippingFee ?? 0,
          }
        : null;
      if (typeof serverTotal !== "number" && items.length > pageSize) {
        // Backend cu tra toan bo: cat trang tai client (chi la duong lui
        // tuong thich, backend moi phan trang that phia server).
        counts = { ALL: items.length };
        summary = {
          codTotal: items.reduce((sum, o) => sum + (o.codAmount ?? o.totalAmount ?? 0), 0),
          prepaidTotal: items.reduce(
            (sum, o) => sum + (o.paymentMethod === "BANK_TRANSFER" ? o.totalAmount ?? 0 : 0),
            0
          ),
          shippingTotal: items.reduce((sum, o) => sum + (o.shippingFee ?? 0), 0),
        };
        for (const o of items) counts[o.status] = (counts[o.status] || 0) + 1;
        total = items.length;
        items = items.slice((page - 1) * pageSize, page * pageSize);
      }
      set((state) => ({
        ordersById: upsertOrdersIntoCache(state.ordersById, items),
        ...(mergeOnly || seq !== ordersPageRequestSeq
          ? {}
          : {
              ordersPageItems: items,
              ordersPageMeta: {
                page,
                pageSize,
                total,
                counts: counts ?? state.ordersPageMeta.counts,
                summary: summary ?? state.ordersPageMeta.summary,
                isLoading: false,
                error: null,
              },
            }),
      }));
      return items;
    } catch (e) {
      const message = e instanceof Error ? e.message : "Không tải được đơn hàng";
      if (!mergeOnly && seq === ordersPageRequestSeq) {
        // Giu nguyen trang/don dang chon khi refresh loi.
        set((state) => ({
          ordersPageMeta: { ...state.ordersPageMeta, isLoading: false, error: message },
        }));
      }
      console.error("Lỗi tải trang đơn hàng:", e);
      return [];
    }
  },

  deleteOrder: async (id) => {
    try {
      const res = await fetch(`/api/orders?id=${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        set((state) => {
          const ordersById = { ...state.ordersById };
          delete ordersById[id];
          return {
            orders: state.orders.filter((o) => o.id !== id),
            ordersPageItems: state.ordersPageItems.filter((o) => o.id !== id),
            ordersById,
            ordersPageMeta: {
              ...state.ordersPageMeta,
              total: Math.max(0, state.ordersPageMeta.total - 1),
            },
          };
        });
        // Nap lai dung trang dang xem de don ke tiep day len (khong tai
        // toan bo danh sach nhu truoc).
        if (get().ordersPageItems.length >= 0 && lastOrdersPageParams.page) {
          void get().fetchOrdersPage(lastOrdersPageParams);
        }
        return true;
      }
    } catch (e) {
      console.error("Lỗi xóa đơn hàng:", e);
    }
    return false;
  },

  fetchChannels: () =>
    dedupeInflight("channels", async () => {
      try {
        const res = await fetch("/api/channels");
        const json = await res.json();
        if (json.success) set({ channels: json.data });
      } catch (e) {
        console.error("Lỗi tải kênh:", e);
      }
    }),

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

  // Bootstrap theo pham vi trang: master data (kenh/kho/san pham/the/
  // mau tra loi nhanh) + hoi thoai chi khi trang can. KHONG tai toan bo
  // don hang o day nua (trang don dung fetchOrdersPage, dashboard/bao
  // cao dung fetchOrdersSummary). Chong goi trung khi navbar + trang cung
  // mount, gioi han 3 request song song de khong tranh pool DB, cache
  // 60s cho master data. Chua co endpoint bootstrap rieng o backend
  // Master data lay bang 1 request /api/bootstrap.
  loadAllInitialData: async (force = false, options) => {
    // Hàng đợi tên/avatar bình luận tự chạy nền ngay khi app mở,
    // không chờ anh vào Hộp thư hay bấm quét.
    startCommentIdentityWorker();
    if (bootstrapInFlight && !force) return bootstrapInFlight;
    const now = Date.now();
    const masterFresh =
      !force && bootstrapLoadedAt.master > 0 && now - bootstrapLoadedAt.master < 60_000;
    const conversationsFresh =
      !force &&
      bootstrapLoadedAt.conversations > 0 &&
      now - bootstrapLoadedAt.conversations < 60_000;
    const needConversations = options?.includeConversations === true;
    if (masterFresh && (!needConversations || conversationsFresh)) return;

    const run = (async () => {
      set({ isLoadingInitialData: true });
      try {
        const tasks: Array<() => Promise<unknown>> = [];
        if (!masterFresh) {
          tasks.push(async () => {
            try {
              const res = await fetch("/api/bootstrap");
              const json = await res.json().catch(() => null);
              const data = json?.data;
              if (!res.ok || json?.success !== true || !data) {
                throw new Error(json?.error || "Bootstrap failed");
              }
              const warehouses: Warehouse[] = Array.isArray(data.warehouses)
                ? data.warehouses
                : [];
              const fallbackWarehouse =
                warehouses.find((w) => w.isDefault) || warehouses[0];
              set((state) => ({
                channels: Array.isArray(data.channels) ? data.channels : state.channels,
                warehouses,
                products: Array.isArray(data.products) ? data.products : state.products,
                tags: Array.isArray(data.tags) ? data.tags : state.tags,
                quickReplies: Array.isArray(data.quickReplies)
                  ? data.quickReplies
                  : state.quickReplies,
                draftOrder: {
                  ...state.draftOrder,
                  warehouseId: warehouses.some(
                    (w) => w.id === state.draftOrder.warehouseId
                  )
                    ? state.draftOrder.warehouseId
                    : fallbackWarehouse?.id || "",
                },
              }));
            } catch {
              // Fallback keeps initial load working if bootstrap is not
              // deployed yet or one master query fails.
              await runWithConcurrency(
                [
                  () => get().fetchChannels(),
                  () => get().fetchWarehouses(),
                  () => get().fetchProducts(),
                  () => get().fetchQuickReplies(),
                  () => get().fetchTags(),
                ],
                3
              );
            }
          });
        }
        if (needConversations && !conversationsFresh) {
          tasks.push(() => get().fetchRealFacebookConversations());
        }
        await runWithConcurrency(tasks, 3);
        const state = get();
        // Chi danh dau da tai khi co du lieu that; tat ca deu trong
        // (pool ban) thi giu moc cu de lan sau tu tai lai.
        if (
          state.channels.length > 0 ||
          state.products.length > 0 ||
          state.warehouses.length > 0
        ) {
          bootstrapLoadedAt.master = Date.now();
          set({ hasLoadedInitialData: true });
        }
        if (needConversations && state.conversations.length > 0) {
          bootstrapLoadedAt.conversations = Date.now();
        }
      } finally {
        set({ isLoadingInitialData: false });
        bootstrapInFlight = null;
      }
    })();
    bootstrapInFlight = run;
    return run;
  },

  activeRightTab: "INFO",
  setActiveRightTab: (activeRightTab) => set({ activeRightTab }),

  draftOrder: emptyDraftOrder(),
  draftOrderOwnerKey: "",
  draftOrdersByOwner: {},
  activateDraftOrderOwner: (conversationId, customerId) => {
    set((state) =>
      switchDraftOrderOwner(state, draftOrderOwnerKey(conversationId, customerId))
    );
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
      // productId LUON la id san pham that trong Neon; bien the luu rieng
      // o variantId. (Truoc day ghep thanh "prodId_variantId" nen don co
      // bien the bi loi FK order_items_productId_fkey khi tao don.)
      const targetSku = variant ? variant.sku : product.sku;
      // Ten mon = ten goc trong kho, KHONG gan " (ten bien the)" (vd "HANH",
      // khong phai "HANH (Hộp 100g)"). Can nang bien the luu rieng o
      // weightGrams ben duoi; hien thi KL o cot rieng tren nhan/đơn.
      const targetName = product.name;
      const unitPrice = variant ? Number(variant.price) || 0 : product.basePrice || 0;
      const targetVariantId = variant?.id || null;

      const existingIdx = state.draftOrder.items.findIndex(
        (it) =>
          it.productId === product.id &&
          (it.variantId || null) === targetVariantId &&
          it.sku === targetSku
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
          productId: product.id,
          variantId: targetVariantId,
          productName: targetName,
          sku: targetSku,
          quantity,
          unitPrice,
          totalPrice: quantity * unitPrice,
          // Can theo BIEN THE da chon (100g/200g), fallback can san pham.
          // Truoc day item khong co weightGrams nen payload SPX mat item_list.
          weightGrams: Number(variant?.weightGrams) || Number(product.weightGrams) || 0,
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
    set((state) => {
      const byOwner = { ...state.draftOrdersByOwner };
      if (state.draftOrderOwnerKey) delete byOwner[state.draftOrderOwnerKey];
      return {
        draftOrdersByOwner: byOwner,
        draftOrder: emptyDraftOrder(state.draftOrder.warehouseId),
      };
    });
  },

  submitCreateOrder: async (customerOverride, options) => {
    const state = get();
    // Khong fallback hoi thoai dau tien: hoi thoai chi dinh (neu co)
    // hoac hoi thoai dang chon that; khong co thi chi tao khi caller
    // truyen ro khach, tranh len don cho nham khach dau danh sach.
    const activeConv = options?.conversationId
      ? state.conversations.find((c) => c.id === options.conversationId)
      : state.conversations.find((c) => c.id === state.selectedConversationId);
    if (options?.conversationId && !activeConv) {
      alert("Hội thoại của đơn này không còn tồn tại, chưa lưu đơn. Mở lại hội thoại của khách rồi thử lại.");
      return null;
    }
    const targetCustomerId =
      options?.customerId || customerOverride?.id || activeConv?.customerId || "";
    if (!activeConv && !targetCustomerId) {
      alert("Chưa chọn khách hàng cho đơn này, chưa lưu đơn.");
      return null;
    }
    if (
      activeConv &&
      targetCustomerId &&
      activeConv.customerId &&
      targetCustomerId !== activeConv.customerId
    ) {
      alert("Khách của đơn không khớp hội thoại đang mở, chưa lưu đơn để tránh ghi nhầm khách.");
      return null;
    }
    // Draft phai thuoc dung hoi thoai/khach dang luu. Draft chua gan
    // chu (khoa rong, vd mo modal truc tiep) thi gan ngay tai day.
    const ownerKey = draftOrderOwnerKey(activeConv?.id, targetCustomerId);
    if (state.draftOrderOwnerKey && ownerKey && state.draftOrderOwnerKey !== ownerKey) {
      alert("Bản nháp đơn đang thuộc khách/hội thoại khác, chưa lưu để tránh ghi nhầm. Mở đúng hội thoại của khách rồi thử lại.");
      return null;
    }

    const baseCustomer =
      (activeConv ? state.customers[activeConv.customerId] : null) || {
        id: targetCustomerId || activeConv?.customerId || "",
        name: activeConv?.customerName || "Khách Hàng Facebook",
        phone: activeConv?.customerPhone || "",
        province: "",
        district: "",
        ward: "",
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
    // Khong ghi de don NEW chi vi trung 9 so cuoi SDT: neu cache co don
    // NEW trung SDT nhung khac customerId thi dung lai bao ro, khong
    // gui len server (server cu co the tai su dung theo SDT) va cung
    // khong tao trung. Don NEW dung customerId thi duoc cap nhat.
    const phoneKey9 = (customer.phone || "").replace(/\D/g, "").replace(/^84/, "0").slice(-9);
    if (phoneKey9.length === 9) {
      const phoneOnlyNew = Object.values(state.ordersById).find(
        (o) =>
          o.status === "NEW" &&
          o.customerId !== targetCustomerId &&
          (o.customerPhone || "").replace(/\D/g, "").replace(/^84/, "0").slice(-9) === phoneKey9
      );
      const exactNew = Object.values(state.ordersById).some(
        (o) => o.status === "NEW" && o.customerId === targetCustomerId
      );
      if (phoneOnlyNew && !exactNew) {
        alert(
          `Có đơn NEW ${phoneOnlyNew.code || ""} trùng 9 số cuối SĐT nhưng thuộc khách/hồ sơ khác nên chưa lưu để tránh ghi đè nhầm. Kiểm tra đơn đó trong tab Đơn hàng trước.`
        );
        return null;
      }
    }

    try {
      const pageId = activeConv?.channelId ? activeConv.channelId.replace(/^fb_/, "") : "";
      const pageName = activeConv?.channelName || "Fanpage Facebook";

      const draftSubtotal = state.draftOrder.items.reduce(
        (sum, it) => sum + (it.unitPrice || 0) * it.quantity,
        0
      );
      const draftTotal = Math.max(
        0,
        draftSubtotal +
          (state.draftOrder.isFreeShipping ? 0 : state.draftOrder.shippingFee || 0) +
          (state.draftOrder.surcharge || 0) -
          (state.draftOrder.discount || 0)
      );
      const draftTransferAmount =
        state.draftOrder.transferAmount > 0
          ? state.draftOrder.transferAmount
          : state.draftOrder.isPaid ||
              state.draftOrder.paymentMethod === "BANK_TRANSFER"
            ? draftTotal
            : 0;
      const payload = {
        // Khong gui channelId gia khi khong co hoi thoai/Trang — server se
        // dung Trang Facebook chinh dang ket noi (khong tao kenh ao).
        channelId: activeConv?.channelId || undefined,
        channelName: pageName,
        pageId,
        pageName,
        customerId: targetCustomerId || customer.id || activeConv?.customerId || "",
        customerName: customer.name || (activeConv ? activeConv.customerName : "Khách Hàng Facebook"),
        customerPhone: customer.phone || (activeConv ? activeConv.customerPhone : ""),
        // 02/12: gui kem avatar khach (tu ho so khach hoac hoi thoai) de don
        // moi hien anh — truoc day payload khong co truong nay nen moi don
        // deu co customerAvatar rong.
        customerAvatar: (customer as any).avatar || activeConv?.customerAvatar || "",
        customerAddress: customer.fullAddress || customer.detailAddress || "",
        // Dia chi co cau truc (picker): server luu vao cac cot province/
        // district/ward + detailAddress/shippingAddress thay vi de "".
        province: customer.province || "",
        district: customer.district || "",
        ward: customer.ward || "",
        detailAddress: customer.detailAddress || "",
        items: state.draftOrder.items,
        shippingFee: state.draftOrder.isFreeShipping ? 0 : state.draftOrder.shippingFee,
        discount: state.draftOrder.discount,
        surcharge: state.draftOrder.surcharge || 0,
        transferAmount: draftTransferAmount,
        isFreeShipping: state.draftOrder.isFreeShipping,
        carrierProvider: state.draftOrder.carrierProvider,
        warehouseId: state.draftOrder.warehouseId,
        internalNote: sanitizeInternalNote(state.draftOrder.internalNote) || "",
        printNote: state.draftOrder.printNote,
        paymentMethod: state.draftOrder.paymentMethod,
        // submitCreateOrder chi dung tu hoi thoai/POS/modal: bao server
        // cap nhat don NEW co san cua khach thay vi tao trung, ke ca khi
        // danh sach orders tren frontend chua tai lai.
        reuseOpenNewOrder: true,
        // Contract cho nhom API: chi tai su dung don NEW dung
        // customerId nay (kem hoi thoai), KHONG chi trung 9 so cuoi
        // SDT cua khach khac. Client da chan ca da biet trong cache;
        // server can ton trong reuseMatch de chan ca chua tai ve.
        reuseMatch: "exact-customer",
        reuseCustomerId: targetCustomerId,
        reuseConversationId: activeConv?.id || options?.conversationId || undefined,
        orderSource: "conversation",
      };

      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (json.success && json.data) {
        const savedOrder = {
          ...json.data,
          reusedExistingOrder: !!json.reusedExistingOrder,
        };
        set((prev) => ({
          orders: prev.orders.some((o) => o.id === savedOrder.id)
            ? prev.orders.map((o) => (o.id === savedOrder.id ? savedOrder : o))
            : [savedOrder, ...prev.orders],
          ordersPageItems: prev.ordersPageItems.map((o) =>
            o.id === savedOrder.id ? savedOrder : o
          ),
          ordersById: { ...prev.ordersById, [savedOrder.id]: savedOrder },
          conversations: prev.conversations.map((c) =>
            activeConv && c.id === activeConv.id ? { ...c, hasOrder: true } : c
          ),
        }));
        get().resetDraftOrder();
        return savedOrder;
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

    set((state) => patchOrderEverywhere(state, orderId, { status }));
  },

  updateOrderInfo: async (orderId, updates) => {
    try {
      const res = await fetch("/api/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, ...updates }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Máy chủ không cập nhật được đơn hàng");
      }
      set((state) =>
        patchOrderEverywhere(state, orderId, {
          ...updates,
          updatedAt: new Date().toISOString(),
        })
      );
      return true;
    } catch (e: any) {
      console.error("Lỗi cập nhật đơn hàng:", e);
      const rawMessage = typeof e?.message === "string" ? e.message : "";
      const friendlyMessage = /prisma|invalid .*invocation|unknown argument/i.test(rawMessage)
        ? "Không lưu được đơn hàng. Dữ liệu chưa thay đổi, vui lòng thử lại."
        : rawMessage || "Không lưu được đơn hàng. Dữ liệu chưa thay đổi, vui lòng thử lại.";
      alert(friendlyMessage);
      return false;
    }
  },

  cancelOrder: async (orderId, reason) => {
    const order = get().ordersById[orderId] || get().orders.find((o) => o.id === orderId);
    if (!order) {
      return { spxAttempted: false, spxOk: false, spxError: "Không tìm thấy đơn hàng" };
    }
    if (!canCancelOrder(order.status)) {
      return {
        spxAttempted: false,
        spxOk: false,
        spxError: "Đơn ở trạng thái này không hủy được (chỉ hủy khi đơn đang chờ lấy hàng)",
      };
    }
    // Nếu đã có vận đơn SPX thì thử hủy vận đơn trước.
    let spxAttempted = false;
    let spxOk = false;
    let spxError: string | undefined;
    const hasSpx = !!order.carrierTrackingCode && order.carrierProvider === "SPX";
    if (hasSpx) {
      spxAttempted = true;
      try {
        const res = await fetch("/api/spx", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "cancel", orderId }),
        });
        const j = await res.json();
        if (!j.success) throw new Error([j.error, j.userAction].filter(Boolean).join(" "));
        spxOk = true;
      } catch (e: any) {
        spxError = e.message || "Gọi SPX thất bại";
      }
    }
    // Hủy đơn local bất kể kết quả SPX (SPX chưa có key nên thường sẽ lỗi — báo rõ, không chặn).
    const cleanExistingNote = sanitizeInternalNote(order.internalNote) || "";
    const note = reason?.trim()
      ? `${cleanExistingNote ? cleanExistingNote + " | " : ""}Hủy đơn: ${reason.trim()}`
      : cleanExistingNote;
    await get().updateOrderInfo(orderId, {
      status: "CANCELLED",
      internalNote: note,
      ...(spxAttempted && spxOk ? { spxStatus: 8, spxStatusText: "Đã hủy" } : {}),
    } as Partial<Order>);
    return { spxAttempted, spxOk, spxError };
  },

  bulkUpdateOrdersStatus: (orderIds, status) => {
    fetch("/api/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderIds, status }),
    }).catch(console.error);

    set((state) => {
      let next = state;
      for (const id of orderIds) next = { ...next, ...patchOrderEverywhere(next, id, { status }) };
      return next;
    });
  },

  bulkPushToCarrier: async (orderIds, carrier, opts) => {
    // Chan o client truoc de modal hien ly do; server chan lai lan nua
    // va chi tra ve don that su duoc day. Chi doi trang thai don server
    // da xac nhan (don thieu thong tin giu nguyen trang thai).
    const state = get();
    const findOrder = (id: string) =>
      state.ordersById[id] || state.orders.find((o) => o.id === id);
    // Validator keo parser dia chi + JSON dia gioi: tai lazy khi day don.
    const { validateOrderForCarrier } = await import(
      "@/lib/orderShippingValidation"
    );
    const blocked = orderIds
      .map((id) => findOrder(id))
      .filter(Boolean)
      .map((o: any) => ({ order: o, check: validateOrderForCarrier(o) }))
      .filter(({ check }) => !check.ok)
      .map(({ order, check }) => ({
        orderId: order.id,
        code: order.code || order.orderCode || order.id,
        missing: check.missing,
        missingLabels: check.missingLabels,
        category: "DATA",
        errorCode: "ORDER_DATA_INCOMPLETE",
        retryable: false,
        userAction: "Bổ sung đúng thông tin còn thiếu trên đơn rồi đẩy lại.",
        uncertain: false,
      }));
    const pushableIds = orderIds.filter((id) => !blocked.some((b) => b.orderId === id));
    let pushed: Array<{
      orderId: string;
      code: string;
      trackingCode?: string;
      allowMutualCheck?: boolean;
      mutualCheckFee?: number;
      allowPartialDelivery?: boolean;
      partialDeliveryFee?: number;
      partialDeliveryNote?: string;
      verifyMismatch?: string;
    }> = [];
    const trackingByOrderId = new Map<string, string>();
    const mutualCheckByOrderId = new Map<
      string,
      {
        allowMutualCheck: boolean;
        mutualCheckFee?: number;
        allowPartialDelivery?: boolean;
        partialDeliveryFee?: number;
      partialDeliveryNote?: string;
        verifyMismatch?: string;
      }
    >();
    let serverBlocked: Array<any> = blocked;
    // SPX: phai tao van don THAT truoc khi danh dau da day. Chi SPX co API
    // that (duong cookie); cac hang khac khong co API nen giu nguyen chi
    // doi trang thai (nghia la giao hang offline cho DVVC).
    // Tao lan luot tung don (khong song song) de khoi don dap SPX + tranh
    // tranh nonce. Don nao tao van don that bai thi BAO LOI that, giu nguyen
    // trang thai, khong danh dau la da day.
    let idsToMark = pushableIds;
    if (carrier === "SPX" && pushableIds.length > 0) {
      const spxFailed: Array<any> = [];
      idsToMark = [];
      for (const id of pushableIds) {
        const o: any = findOrder(id);
        const code = o?.code || o?.orderCode || id;
        // Don da co ma van don thi khoi tao lai (route cung chan tao lai).
        if ((o?.carrierTrackingCode || "").trim()) {
          trackingByOrderId.set(id, o.carrierTrackingCode.trim());
          idsToMark.push(id);
          continue;
        }
        try {
          const res = await fetch("/api/spx", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "create",
              orderId: id,
              // Đồng kiểm + Giao một phần SPX: mặc định BẬT, chỉ tắt
              // khi modal chọn tắt rõ. Server tự tắt giao một phần cho
              // đơn 1 sản phẩm/SPX không hỗ trợ và trả ghi chú rõ.
              allowMutualCheck: opts?.allowMutualCheck !== false,
              allowPartialDelivery: opts?.allowPartialDelivery !== false,
            }),
          });
          const j = await res.json().catch(() => null);
          const trackingNo = j?.data?.trackingNo || j?.data?.tracking_no || "";
          if (res.ok && j?.success && trackingNo) {
            trackingByOrderId.set(id, trackingNo);
            mutualCheckByOrderId.set(id, {
              allowMutualCheck:
                typeof j.data?.allowMutualCheck === "boolean"
                  ? j.data.allowMutualCheck
                  : opts?.allowMutualCheck !== false,
              ...(typeof j.data?.mutualCheckFee === "number"
                ? { mutualCheckFee: j.data.mutualCheckFee }
                : {}),
              allowPartialDelivery:
                typeof j.data?.allowPartialDelivery === "boolean"
                  ? j.data.allowPartialDelivery
                  : opts?.allowPartialDelivery !== false,
              ...(typeof j.data?.partialDeliveryFee === "number"
                ? { partialDeliveryFee: j.data.partialDeliveryFee }
                : {}),
              ...(j.data?.partialDeliveryNote
                ? { partialDeliveryNote: String(j.data.partialDeliveryNote) }
                : {}),
              ...(j.data?.verifyMismatch
                ? { verifyMismatch: String(j.data.verifyMismatch) }
                : {}),
            });
            idsToMark.push(id);
            // Route /api/spx da luu ma van don + spxStatusText vao DB;
            // cap nhat state cuc bo de cot Hanh trinh hien ma ngay.
            set((s) =>
              patchOrderEverywhere(s, id, {
                carrierProvider: "SPX",
                carrierTrackingCode: trackingNo,
                spxStatusText: "Đang chờ lấy hàng",
                spxTrackingLink:
                  j.data.trackingLink || findOrder(id)?.spxTrackingLink || "",
                spxMutualCheck: mutualCheckByOrderId.get(id)?.allowMutualCheck,
                spxMutualCheckFee: mutualCheckByOrderId.get(id)?.mutualCheckFee,
                spxPartialDelivery: mutualCheckByOrderId.get(id)?.allowPartialDelivery,
                spxPartialDeliveryFee: mutualCheckByOrderId.get(id)?.partialDeliveryFee,
              })
            );
          } else {
            spxFailed.push({
              orderId: id,
              code,
              missing: [j?.uncertain ? "uncertain" : "spx"],
              missingLabels: [j?.error || "Không tạo được vận đơn SPX"],
              category: j?.category,
              errorCode: j?.code,
              retryable: j?.retryable,
              userAction: j?.userAction,
              uncertain: Boolean(j?.uncertain),
            });
          }
        } catch (e) {
          console.error(e);
          spxFailed.push({
            orderId: id,
            code,
            missing: ["error"],
            missingLabels: ["Lỗi kết nối máy chủ khi gọi tạo vận đơn SPX"],
            category: "APP",
            errorCode: "SPX_PUSH_CONNECTION_ERROR",
            retryable: true,
            userAction: "Kiểm tra lại đơn/vận đơn trên SPX trước khi đẩy lại để tránh trùng.",
            uncertain: false,
          });
        }
      }
      serverBlocked = [...blocked, ...spxFailed];
    }
    if (idsToMark.length > 0) {
      try {
        const res = await fetch("/api/orders", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderIds: idsToMark,
            carrier,
            status: "WAITING_SHIPPER",
            ...(opts?.carrierNote?.trim() ? { carrierNote: opts.carrierNote.trim() } : {}),
          }),
        });
        const j = await res.json();
        pushed = (Array.isArray(j.pushed) ? j.pushed : []).map((p: any) => ({
          ...p,
          trackingCode:
            p.trackingCode ||
            trackingByOrderId.get(p.orderId) ||
            findOrder(p.orderId)?.carrierTrackingCode ||
            "",
          ...(mutualCheckByOrderId.get(p.orderId) || {}),
        }));
        serverBlocked = [...serverBlocked, ...(Array.isArray(j.blocked) ? j.blocked : [])];
        // PATCH loi 500 (vd giao dich Prisma chet) ma khong co blocked thi
        // phai hien loi that — truoc day loi nay bi nuot im, don khong day
        // duoc ma hop ket qua cung khong bao gi.
        if (!res.ok && !(Array.isArray(j.blocked) && j.blocked.length > 0)) {
          serverBlocked = [
            ...serverBlocked,
            ...idsToMark.map((id) => {
              const o: any = findOrder(id);
              return {
                orderId: id,
                code: o?.code || o?.orderCode || id,
                missing: ["error"],
                missingLabels: [j?.error || "Lỗi máy chủ khi cập nhật đơn"],
              };
            }),
          ];
        }
        set((s) => {
          let next = s;
          for (const p of pushed) {
            next = {
              ...next,
              ...patchOrderEverywhere(next, p.orderId, {
                status: "WAITING_SHIPPER",
                carrierProvider: carrier,
                ...(p.trackingCode
                  ? { carrierTrackingCode: p.trackingCode }
                  : {}),
              }),
            };
          }
          return next;
        });
      } catch (e) {
        console.error(e);
        serverBlocked = [
          ...serverBlocked,
          ...idsToMark.map((id) => {
            const o: any = findOrder(id);
            return {
              orderId: id,
              code: o?.code || o?.orderCode || id,
              missing: ["error"],
              missingLabels: ["Lỗi kết nối máy chủ"],
            };
          }),
        ];
      }
    }
    return { pushed, blocked: serverBlocked };
  },
}));

