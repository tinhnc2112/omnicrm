"use client";

import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import {
  Search,
  Trash2,
  X,
  XCircle,
  Copy,
  Calendar,
  Download,
  RefreshCw,
  Truck,
  Printer,
  Zap,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  User,
  Phone,
  Plus,
  Info,
  Menu,
  Filter,
  ShoppingBag,
  Warehouse,
  Package,
  Coins,
  Store,
  Pencil,
  Users,
  Layers,
  Scale,
} from "lucide-react";
import { useCrmStore, canCancelOrder } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import { CarrierProvider, Order, OrderItem, OrderStatus, Product, ProductVariant } from "@/types";
import { detectCarrier } from "@/lib/phoneHelpers";
import { isLandiOrder, orderSourceLabel, summarizeOrdersBySource } from "@/lib/orderSource.js";
import { AUTO_SYNC_ENABLED } from "@/lib/autoSyncConfig";
import {
  getOrderPaymentSummary,
  sanitizeInternalNote,
} from "@/lib/orderPayment";
import { CustomerAvatar } from "@/components/conversations/CustomerAvatar";
const OrderPancakeDetailModal = dynamic(
  () => import("@/components/modals/OrderPancakeDetailModal").then((m) => m.OrderPancakeDetailModal),
  { ssr: false }
);
const SpxLabelPrintModal = dynamic(
  () => import("@/components/modals/SpxLabelPrintModal").then((m) => m.SpxLabelPrintModal),
  { ssr: false }
);
const CancelOrderModal = dynamic(
  () => import("@/components/orders/CancelOrderModal").then((m) => m.CancelOrderModal),
  { ssr: false }
);
import { AddressPicker } from "@/components/orders/LazyAddressPicker";
import { EMPTY_ADDRESS, buildFullAddress, type AddressPickerValue } from "@/components/orders/addressPickerValue";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge, badgeVariants } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { HoverDropdownMenu } from "@/components/ui/hover-dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type TimeRangeFilter =
  | "ALL"
  | "TODAY"
  | "YESTERDAY"
  | "LAST_7_DAYS"
  | "LAST_30_DAYS"
  | "THIS_MONTH"
  | "CUSTOM";

// Nhãn tiếng Việt cho mọi trạng thái đơn (dùng cho badge trạng thái + dropdown đổi trạng thái)
const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  NEW: "Mới",
  PENDING_STOCK: "Chờ hàng",
  CONFIRMED: "Đã xác nhận",
  PACKING: "Đang đóng hàng",
  WAITING_SHIPPER: "Chờ chuyển hàng",
  SHIPPED: "Đã gửi hàng",
  DELIVERED: "Đã nhận",
  PAID: "Đã thu tiền",
  RETURNING: "Đang hoàn",
  EXCHANGING: "Đang đổi",
  PARTIAL_RETURN: "Hoàn 1 phần",
  RETURNED: "Đã hoàn",
  CANCELLED: "Đã hủy",
};

// Thứ tự trạng thái trong dropdown đổi trạng thái (khớp các tab trạng thái phía trên)
const ORDER_STATUS_ORDER: OrderStatus[] = [
  "NEW",
  "PENDING_STOCK",
  "CONFIRMED",
  "PACKING",
  "WAITING_SHIPPER",
  "SHIPPED",
  "DELIVERED",
  "PAID",
  "RETURNING",
  "EXCHANGING",
  "PARTIAL_RETURN",
  "RETURNED",
  "CANCELLED",
];

// Chuyen trang thai server cho phep (phan anh ORDER_STATUS_TRANSITIONS
// o src/lib/orderApi.ts — server van la nguon su that va chan lai).
const PRE_SHIP_STATUSES: OrderStatus[] = ["NEW", "PENDING_STOCK", "CONFIRMED", "PACKING", "WAITING_SHIPPER"];
const ALLOWED_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  NEW: [...PRE_SHIP_STATUSES, "CANCELLED"],
  PENDING_STOCK: [...PRE_SHIP_STATUSES, "CANCELLED"],
  CONFIRMED: [...PRE_SHIP_STATUSES, "CANCELLED"],
  PACKING: [...PRE_SHIP_STATUSES, "CANCELLED"],
  WAITING_SHIPPER: [...PRE_SHIP_STATUSES, "SHIPPED", "RETURNING", "RETURNED", "CANCELLED"],
  SHIPPED: ["SHIPPED", "DELIVERED", "PAID", "RETURNING", "EXCHANGING", "PARTIAL_RETURN", "RETURNED"],
  DELIVERED: ["DELIVERED", "PAID", "RETURNING", "EXCHANGING", "PARTIAL_RETURN", "RETURNED"],
  PAID: ["PAID", "DELIVERED", "RETURNING", "EXCHANGING", "PARTIAL_RETURN", "RETURNED"],
  RETURNING: ["RETURNING", "PARTIAL_RETURN", "RETURNED", "EXCHANGING"],
  EXCHANGING: ["EXCHANGING", "SHIPPED", "DELIVERED", "PARTIAL_RETURN", "RETURNED"],
  PARTIAL_RETURN: ["PARTIAL_RETURN", "RETURNING", "RETURNED", "DELIVERED", "PAID"],
  RETURNED: ["RETURNED"],
  CANCELLED: ["CANCELLED"],
};
const DELETABLE_STATUSES: OrderStatus[] = ["NEW", "PENDING_STOCK", "CONFIRMED", "PACKING", "CANCELLED"];
const isSpxWaybillCancelledUi = (o: Order) => {
  if (o.spxStatus === 8) return true;
  const text = String((o as any).spxStatusText || "").trim().toLowerCase();
  return (
    /^cancelled\b/.test(text) ||
    /^canceled\b/.test(text) ||
    text.includes("— cancelled") ||
    text.includes("- cancelled") ||
    text.includes("đã hủy")
  );
};
const canDeleteOrder = (o: Order) =>
  !(o.carrierProvider === "SPX" && o.carrierTrackingCode && !isSpxWaybillCancelledUi(o)) &&
  (DELETABLE_STATUSES.includes(o.status) ||
    (o.status === "WAITING_SHIPPER" && isSpxWaybillCancelledUi(o)));

// Badge variant trang thai (shadcn, dang NHAT) — mau ngu nghia dinh nghia
// 1 lan duy nhat o tailwind.config (colors.status: soft = nen, fg = chu).
const STATUS_BADGE_VARIANT: Record<
  OrderStatus,
  | "statusNew"
  | "statusWaitingStock"
  | "statusConfirmed"
  | "statusPacking"
  | "statusWaitingShipper"
  | "statusShipped"
  | "statusReceived"
  | "statusPaid"
  | "statusReturning"
  | "statusExchanging"
  | "statusPartialReturn"
  | "statusReturned"
  | "statusCancelled"
> = {
  NEW: "statusNew",
  PENDING_STOCK: "statusWaitingStock",
  CONFIRMED: "statusConfirmed",
  PACKING: "statusPacking",
  WAITING_SHIPPER: "statusWaitingShipper",
  SHIPPED: "statusShipped",
  DELIVERED: "statusReceived",
  PAID: "statusPaid",
  RETURNING: "statusReturning",
  EXCHANGING: "statusExchanging",
  PARTIAL_RETURN: "statusPartialReturn",
  RETURNED: "statusReturned",
  CANCELLED: "statusCancelled",
};

// Mau pill trang thai DAM (nen dac + chu trang) cho the don mobile kieu Pancake.
// Mau chot: Moi #08979C, Cho chuyen hang #EB2F96, Da gui hang #FA8C16,
// Da nhan #52C41A, Da huy #F5222D; cac trang thai khac lay mau tuong ung.
const STATUS_PILL_SOLID: Record<string, string> = {
  NEW: "#08979C",
  WAITING_SHIPPER: "#EB2F96",
  SHIPPED: "#FA8C16",
  DELIVERED: "#52C41A",
  CANCELLED: "#F5222D",
  CONFIRMED: "#1890FF",
  PACKING: "#722ED1",
  PENDING_STOCK: "#FAAD14",
  PAID: "#13C2C2",
  RETURNED: "#8C8C8C",
  RETURNING: "#F5222D",
  EXCHANGING: "#722ED1",
  PARTIAL_RETURN: "#FAAD14",
};

// Mau tab loc trang thai (dang NHAT) + vien dam khi tab dang chon.
// Tat ca la chuoi tinh (class Tailwind viet san) de JIT quet duoc.
const STATUS_TAB_STYLE: Record<string, string> = {
  NEW: "border-status-new-fg/20 bg-status-new-soft text-status-new-fg",
  PENDING_STOCK: "border-status-waitingStock-fg/20 bg-status-waitingStock-soft text-status-waitingStock-fg",
  CONFIRMED: "border-status-confirmed-fg/20 bg-status-confirmed-soft text-status-confirmed-fg",
  PACKING: "border-status-packing-fg/20 bg-status-packing-soft text-status-packing-fg",
  WAITING_SHIPPER: "border-status-waitingShipper-fg/20 bg-status-waitingShipper-soft text-status-waitingShipper-fg",
  SHIPPED: "border-status-shipped-fg/20 bg-status-shipped-soft text-status-shipped-fg",
  DELIVERED: "border-status-received-fg/20 bg-status-received-soft text-status-received-fg",
  PAID: "border-status-paid-fg/20 bg-status-paid-soft text-status-paid-fg",
  RETURNING: "border-status-returning-fg/20 bg-status-returning-soft text-status-returning-fg",
  EXCHANGING: "border-status-exchanging-fg/20 bg-status-exchanging-soft text-status-exchanging-fg",
  PARTIAL_RETURN: "border-status-partialReturn-fg/20 bg-status-partialReturn-soft text-status-partialReturn-fg",
  RETURNED: "border-status-returned-fg/20 bg-status-returned-soft text-status-returned-fg",
  CANCELLED: "border-status-cancelled-fg/20 bg-status-cancelled-soft text-status-cancelled-fg",
};
const STATUS_TAB_ACTIVE_BORDER: Record<string, string> = {
  NEW: "border-status-new-fg",
  PENDING_STOCK: "border-status-waitingStock-fg",
  CONFIRMED: "border-status-confirmed-fg",
  PACKING: "border-status-packing-fg",
  WAITING_SHIPPER: "border-status-waitingShipper-fg",
  SHIPPED: "border-status-shipped-fg",
  DELIVERED: "border-status-received-fg",
  PAID: "border-status-paid-fg",
  RETURNING: "border-status-returning-fg",
  EXCHANGING: "border-status-exchanging-fg",
  PARTIAL_RETURN: "border-status-partialReturn-fg",
  RETURNED: "border-status-returned-fg",
  CANCELLED: "border-status-cancelled-fg",
};

// Tien do hanh trinh theo trang thai don (6 chang: Moi -> Da xac nhan ->
// Dang dong hang -> Cho chuyen hang -> Da gui hang -> Da nhan). Chi dung
// du lieu that (hang VC + ma van don neu co); kho chua co su kien van
// chuyen chi tiet vi SPX chua noi that.
const JOURNEY_STAGES = ["Mới", "Đã xác nhận", "Đang đóng hàng", "Chờ chuyển hàng", "Đã gửi hàng", "Đã nhận"];
const JOURNEY_STEP: Record<OrderStatus, number> = {
  NEW: 1,
  PENDING_STOCK: 1,
  CONFIRMED: 2,
  PACKING: 3,
  WAITING_SHIPPER: 4,
  SHIPPED: 5,
  DELIVERED: 6,
  PAID: 6,
  RETURNING: 6,
  EXCHANGING: 6,
  PARTIAL_RETURN: 6,
  RETURNED: 6,
  CANCELLED: 0,
};

// ---------- Hành trình SPX (mốc thật từ POST /api/spx action "track") ----------
// Tra cứu 1 lần khi mở trang cho đơn có mã vận đơn SPX đang vận chuyển; không
// gọi lại mỗi lần poll để khỏi dồn dập SPX. Mốc mới nhất hiện ở cột Hành trình.
type SpxJourneyEvent = { desc: string; time: string };
type SpxJourneyInfo = {
  latest: SpxJourneyEvent;
  events: SpxJourneyEvent[];
  fetchedAt: number;
  error?: string;
};
// Chỉ đơn đang vận chuyển / đã giao mới cần tra hành trình SPX.
const JOURNEY_TRACKABLE_STATUSES: OrderStatus[] = ["WAITING_SHIPPER", "SHIPPED", "DELIVERED"];
const JOURNEY_AUTOFETCH_MAX = 10;
const JOURNEY_AUTOFETCH_GAP_MS = 500;
// Tra hanh trinh loi thi tu thu lai sau 15 phut (khi danh sach don doi) thay
// vi danh dau da tra xong vinh vien — truoc day mo trang 1 lan gap loi la
// cot Hanh trinh ket o du lieu cu ca phien (vu cookie SPX het han 05/12).
const JOURNEY_RETRY_AFTER_MS = 15 * 60 * 1000;

// Rut gon loi tra hanh trinh de hien trong o hep 167px: het han cookie thi
// noi thang nguyen nhan + cach xu ly, cac loi khac giu nguyen van.
function shortJourneyError(err?: string): string {
  const e = (err || "").trim();
  if (!e) return "";
  if (/hết hạn|het han|401|403|10010|cookie/i.test(e)) return "Phiên SPX hết hạn — cần cập nhật cookie";
  if (/không tìm thấy|khong tim thay|1000/i.test(e)) return "SPX không tìm thấy vận đơn này";
  if (/prisma|invalid .*invocation|database|connection|econn|timeout/i.test(e)) {
    return "Chưa cập nhật được hành trình — bấm thử lại";
  }
  return e;
}

// Định dạng giờ mốc hành trình: "02/12 21:51".
// LƯU Ý: actual_time của SPX là timestamp "giờ treo tường" — phần giờ UTC
// của nó chính là giờ hiển thị trên portal SPX (đã kiểm chứng: mốc mới
// nhất 02/12 21:51, mốc cuối 02/12 04:55). Vì vậy format theo UTC, KHÔNG
// cộng thêm 7 giờ (cộng 7 sẽ thành 03/12 04:51, sai với portal).
function formatJourneyTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("vi-VN", {
      timeZone: "UTC",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
    return `${get("day")}/${get("month")} ${get("hour")}:${get("minute")}`;
  } catch {
    const dd = String(d.getUTCDate()).padStart(2, "0");
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    const hh = String(d.getUTCHours()).padStart(2, "0");
    const mi = String(d.getUTCMinutes()).padStart(2, "0");
    return `${dd}/${mm} ${hh}:${mi}`;
  }
}

// Chuẩn hoá mốc hành trình từ response track (đường cookie trả `events`,
// đường chính thức trả `tracking_info`): lấy mô tả + giờ, mới nhất trước.
function normalizeJourneyEvents(data: any): SpxJourneyEvent[] {
  const raw: any[] = Array.isArray(data?.events)
    ? data.events
    : Array.isArray(data?.tracking_info)
      ? data.tracking_info
      : [];
  const events: SpxJourneyEvent[] = [];
  for (const e of raw) {
    // tracking_name (status) là mốc cụ thể ("Packed in Domestic Sorting
    // Centre"); milestone_name (description) chỉ là nhóm chung ("In transit").
    const desc = String(
      e.status || e.tracking_name || e.description || e.milestone_name || ""
    ).trim();
    if (!desc) continue;
    let time = "";
    if (typeof e.time === "string" && e.time) time = e.time;
    else if (typeof e.timeUnix === "number" && e.timeUnix) time = new Date(e.timeUnix * 1000).toISOString();
    else if (typeof e.actual_time === "number" && e.actual_time) time = new Date(e.actual_time * 1000).toISOString();
    else if (typeof e.time === "number" && e.time) time = new Date(e.time * 1000).toISOString();
    if (!time || isNaN(new Date(time).getTime())) continue;
    events.push({ desc, time });
  }
  events.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  return events;
}
// Nhan ngan cho cot VC (chi chu + tick, khong logo).
const CARRIER_SHORT_LABEL: Record<string, string> = {
  SPX: "SPX",
  GHN: "GHN",
  GHTK: "GHTK",
  VIETTEL_POST: "Viettel",
  JT_EXPRESS: "J&T",
};
// Nhãn ĐVVC (cột VC, thẻ mobile, cột Hành trình, hóa đơn) chỉ hiện khi
// đơn THẬT SỰ có mã vận đơn. carrierProvider được ghi ngay khi bấm đẩy
// (kể cả đẩy lỗi/chưa rõ kết quả, đơn 0132 17/12/2026) nên chỉ dựa vào
// carrierProvider sẽ hiện SPX gây hiểu nhầm là đã đẩy thành công.
const hasCarrierWaybill = (o: {
  carrierProvider?: string | null;
  carrierTrackingCode?: string | null;
}): boolean =>
  Boolean(o.carrierProvider) && Boolean((o.carrierTrackingCode || "").trim());

const TIME_RANGE_OPTIONS: { key: TimeRangeFilter; label: string }[] = [
  { key: "TODAY", label: "Hôm nay" },
  { key: "YESTERDAY", label: "Hôm qua" },
  { key: "LAST_7_DAYS", label: "7 ngày qua" },
  { key: "LAST_30_DAYS", label: "30 ngày qua" },
  { key: "THIS_MONTH", label: "Tháng này" },
  { key: "ALL", label: "Toàn thời gian" },
];

const formatVND = (n?: number) => `${(n ?? 0).toLocaleString("vi-VN")}đ`;

// Biểu tượng kênh bán của đơn: Facebook = logo f gradient, Zalo = ô xanh chữ Z, TikTok = ô đen chữ t.
// Kênh suy ra từ channelId (fb_ / zalo_ / tiktok_) hoặc channelName; mặc định là Facebook vì mọi đơn hiện tại đều từ Fanpage.
const OrderChannelIcon = React.memo(function OrderChannelIcon({
  channelId,
  channelName,
  creationSource,
  tags,
}: {
  channelId?: string;
  channelName?: string;
  creationSource?: string;
  tags?: string[];
}) {
  // Don tu landi: vong tron cam chu "L" trang (anh chot 24/12), khac
  // han logo Facebook (anh yeu cau 24/12/2026). Nhan dien bang
  // creationSource "landi", fallback the "Landi giavikinhmon" — don
  // landi van mang channelId kenh Facebook nen phai xet truoc.
  if (isLandiOrder({ creationSource, tags })) {
    return (
      <span
        className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-[#F97316] text-[10px] font-bold leading-none text-white"
        title="Đơn từ Landi giavikinhmon"
        aria-label="Đơn từ Landi giavikinhmon"
      >
        L
      </span>
    );
  }
  const id = (channelId || "").toLowerCase();
  const name = (channelName || "").toLowerCase();
  const isZalo = id.startsWith("zalo") || name.includes("zalo");
  const isTiktok =
    id.startsWith("tiktok") || id.includes("tiktok") || name.includes("tiktok");
  if (isZalo) {
    return (
      <span className="h-3.5 w-3.5 rounded-[6px] bg-[#0068FF] text-white flex items-center justify-center font-bold text-[11px] leading-none translate-y-[1px] shrink-0">
        Z
      </span>
    );
  }
  if (isTiktok) {
    return (
      <span className="h-3.5 w-3.5 rounded-[6px] bg-black text-white flex items-center justify-center font-bold text-[11px] leading-none translate-y-[1px] shrink-0">
        t
      </span>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" aria-label="Facebook">
      <defs>
        <linearGradient id="fb-ord-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#18ACFE" />
          <stop offset="100%" stopColor="#0163E0" />
        </linearGradient>
      </defs>
      <path
        fill="url(#fb-ord-grad)"
        d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"
      />
    </svg>
  );
});

// Nhan nguon don (cot "Nguon don" file xuat Excel + tong hop theo
// nguon): dung chung @/lib/orderSource.js — landi tach rieng khoi
// Facebook, don Facebook giu nguyen "Facebook: <ten Trang>".

export default function OrdersPage() {
  const { ordersPageItems: orders, ordersPageMeta, ordersById, customers, products, warehouses, channels, updateOrderStatus, updateOrderInfo, updateCustomer, bulkUpdateOrdersStatus, bulkPushToCarrier, deleteOrder, fetchOrdersPage } = useCrmStore(
    useShallow((s) => ({ ordersPageItems: s.ordersPageItems, ordersPageMeta: s.ordersPageMeta, ordersById: s.ordersById, customers: s.customers, products: s.products, warehouses: s.warehouses, channels: s.channels, updateOrderStatus: s.updateOrderStatus, updateOrderInfo: s.updateOrderInfo, updateCustomer: s.updateCustomer, bulkUpdateOrdersStatus: s.bulkUpdateOrdersStatus, bulkPushToCarrier: s.bulkPushToCarrier, deleteOrder: s.deleteOrder, fetchOrdersPage: s.fetchOrdersPage }))
  );

  const [activeStatusTab, setActiveStatusTab] = useState<string>("ALL");
  // Loc nguon ban kieu Poscake: Tat ca / Ban tai quay / Online. Don cua app deu
  // la Online (Facebook/Zalo/TikTok); "Ban tai quay" loc theo kenh POS/quay.
  const [activeSource, setActiveSource] = useState<"ALL" | "POS" | "ONLINE">("ALL");
  // Tab phu kieu Poscake: "Don hang" (tat ca) / "Can xu ly" (don Moi chua xu ly).
  const [activeSubTab, setActiveSubTab] = useState<"ORDERS" | "NEED_ACTION">("ORDERS");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersPageSize, setOrdersPageSize] = useState(50);
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearchQuery(searchQuery.trim()), 350);
    return () => window.clearTimeout(t);
  }, [searchQuery]);
  // Mobile kieu Pancake: o tim an mac dinh (mo bang icon kinh lup o header),
  // hang loc trang thai hien mac dinh (an/hien bang icon loc o header).
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileStatusOpen, setMobileStatusOpen] = useState(true);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isCarrierModalOpen, setIsCarrierModalOpen] = useState(false);
  const [selectedCarrier, setSelectedCarrier] = useState<CarrierProvider>("SPX");
  const [carrierNote, setCarrierNote] = useState("Đơn vị vận chuyển lấy hàng trong chiều nay");
  // Đồng kiểm SPX: mặc định BẬT mỗi lần mở modal đẩy đơn (khách xem
  // hàng, không cho thử); anh tắt theo lần đẩy nếu cần.
  const [spxMutualCheck, setSpxMutualCheck] = useState(true);
  // Giao một phần SPX: mặc định BẬT mỗi lần mở modal (anh chốt
  // 26/12/2026), anh tắt theo lần đẩy nếu cần. Đơn 1 sản phẩm server
  // tự tắt dịch vụ và báo ghi chú, không chặn đẩy.
  const [spxPartialDelivery, setSpxPartialDelivery] = useState(true);
  useEffect(() => {
    if (isCarrierModalOpen) {
      setSpxMutualCheck(true);
      setSpxPartialDelivery(true);
    }
  }, [isCarrierModalOpen]);
  // Ket qua day don lan gan nhat: don nao day duoc, don nao bi chan + ly do.
  const [pushResult, setPushResult] = useState<{
    pushed: Array<{
      orderId: string;
      code: string;
      trackingCode?: string;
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
  } | null>(null);
  // Hop thong bao ket qua day don (so don thanh cong / that bai).
  const [isPushResultOpen, setIsPushResultOpen] = useState(false);
  // Don day thanh cong dang cho in nhan khi co loi mot phan. Thanh cong
  // toan bo thi mo thang modal in, khong qua hop ket qua.
  const pendingLabelPrintOrdersRef = useRef<Order[] | null>(null);

  // Modal chỉnh sửa toàn diện thông tin đơn hàng chuẩn Pancake
  const [selectedOrderToEdit, setSelectedOrderToEdit] = useState<Order | null>(null);
  // In don = in NHAN VAN DON SPX theo mau Pancake (gom, kho 100mm).
  // Cac don dang mo modal in nhan: 1 don khi bam tu menu dong / chi tiet
  // don, nhieu don khi bam "In đơn" o thanh cong cu voi nhieu don da chon.
  const [labelPrintOrders, setLabelPrintOrders] = useState<Order[] | null>(null);

  // Modal xác nhận hủy đơn
  const [orderToCancel, setOrderToCancel] = useState<Order | null>(null);

  // Modal xac nhan xoa don (mo tu menu trang thai tren dong don)
  const [orderToDelete, setOrderToDelete] = useState<Order | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Modal xac nhan tao don trung lap (dung hop thoai nhu Poscake)
  const [orderToDuplicate, setOrderToDuplicate] = useState<Order | null>(null);
  const [isDuplicating, setIsDuplicating] = useState(false);



  // Thong bao nhe (toast) thay cho alert(): sao chep ma, xoa/nhan ban xong...
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4000);
  };

  // Modal chỉnh sửa thông tin khách hàng từ danh sách đơn hàng
  const [editingOrderCustomer, setEditingOrderCustomer] = useState<Order | null>(null);
  const [editCustName, setEditCustName] = useState("");
  const [editCustPhone, setEditCustPhone] = useState("");
  const [editCustAddress, setEditCustAddress] = useState("");
  const [editCustNote, setEditCustNote] = useState("");

  const openEditCustomerOrderModal = (o: Order) => {
    setEditingOrderCustomer(o);
    setEditCustName(o.customerName || "");
    setEditCustPhone(o.customerPhone || "");
    setEditCustAddress(o.customerAddress || (o as any).fullAddress || "");
    setEditCustNote(o.printNote || sanitizeInternalNote(o.internalNote) || "");
  };

  const handleSaveOrderCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrderCustomer) return;

    await updateOrderInfo(editingOrderCustomer.id, {
      customerName: editCustName.trim(),
      customerPhone: editCustPhone.trim(),
      customerAddress: editCustAddress.trim(),
      fullAddress: editCustAddress.trim(),
      detailAddress: editCustAddress.trim(),
      printNote: editCustNote.trim(),
    });

    if (editingOrderCustomer.customerId) {
      updateCustomer(editingOrderCustomer.customerId, {
        name: editCustName.trim(),
        phone: editCustPhone.trim(),
        fullAddress: editCustAddress.trim(),
        detailAddress: editCustAddress.trim(),
      });
    }

    setEditingOrderCustomer(null);
  };

  // Tra cứu theo thời gian.
  // Mặc định là ALL (toàn thời gian) để trang vẫn hiện đủ đơn như trước khi nối lọc:
  // dữ liệu đơn hiện tại đều từ cuối tháng 10, nếu mặc định TODAY thì trang sẽ trống.
  const [timeRange, setTimeRange] = useState<TimeRangeFilter>("ALL");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  // In đơn 80mm: danh sách đơn đang chờ in (render vào vùng in rồi gọi window.print())
  const [printOrders, setPrintOrders] = useState<Order[] | null>(null);
  const printOrdersRef = useRef<Order[]>([]);

  // Hành trình SPX: mốc mới nhất theo mã vận đơn (lấy khi mở trang; tra lỗi
  // thì tự thử lại sau 15 phút thay vì kẹt ở dữ liệu cũ cả phiên).
  const [journeyByOrder, setJourneyByOrder] = useState<Record<string, SpxJourneyInfo>>({});
  const [journeyLoadingIds, setJourneyLoadingIds] = useState<Record<string, boolean>>({});
  // Sao chep ma van don: id don vua copy (hien tick xanh trong 2 giay).
  const [copiedTrackingId, setCopiedTrackingId] = useState<string | null>(null);
  // Sao chep SDT: id don vua copy (hien tick xanh trong 2 giay).
  const [copiedPhoneId, setCopiedPhoneId] = useState<string | null>(null);
  const journeyFetchingRef = useRef<Set<string>>(new Set());
  const journeyFetchedIdsRef = useRef<Set<string>>(new Set());
  // Mốc tra lỗi gần nhất theo đơn (để tự thử lại sau JOURNEY_RETRY_AFTER_MS).
  const journeyFailedAtRef = useRef<Map<string, number>>(new Map());
  const [journeyRetryTick, setJourneyRetryTick] = useState(0);

  // Tao nhip de hieu ung tra hanh trinh chay lai sau khi het thoi gian cho,
  // ke ca khi danh sach don khong doi. Neu khong, loi cu bi giu suot phien.
  useEffect(() => {
    if (!AUTO_SYNC_ENABLED) return;
    const timer = window.setInterval(
      () => setJourneyRetryTick((tick) => tick + 1),
      60 * 1000
    );
    return () => window.clearInterval(timer);
  }, []);

  // Tra hành trình SPX cho 1 đơn. Route track bắt buộc có orderId (để tìm
  // đơn + lưu spxStatusText mới vào DB); trackingNo lấy từ mã vận đơn của đơn.
  // Chỉ đánh dấu "đã tra" khi tra THÀNH CÔNG — tra lỗi thì ghi mốc lỗi để
  // hiệu ứng tự tra thử lại sau 15 phút (trước đây đánh dấu ngay từ đầu nên
  // lỗi 1 lần là không bao giờ tự tra lại trong phiên).
  const fetchOrderJourney = useCallback(async (order: Order) => {
    const trackingNo = (order.carrierTrackingCode || "").trim();
    if (!trackingNo) return;
    if (journeyFetchingRef.current.has(order.id)) return;
    journeyFetchingRef.current.add(order.id);
    setJourneyLoadingIds((m) => ({ ...m, [order.id]: true }));
    try {
      const res = await fetch("/api/spx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "track", orderId: order.id, trackingNo }),
      });
      const j = await res.json();
      if (!j.success) throw new Error([j.error, j.userAction].filter(Boolean).join(" "));
      const events = normalizeJourneyEvents(j.data);
      if (events.length === 0) {
        journeyFailedAtRef.current.set(order.id, Date.now());
        setJourneyByOrder((m) => ({
          ...m,
          [order.id]: { latest: { desc: "", time: "" }, events: [], fetchedAt: Date.now(), error: "SPX chưa trả mốc hành trình" },
        }));
        return;
      }
      journeyFetchedIdsRef.current.add(order.id);
      journeyFailedAtRef.current.delete(order.id);
      setJourneyByOrder((m) => ({
        ...m,
        [order.id]: { latest: events[0], events, fetchedAt: Date.now() },
      }));
    } catch (err: any) {
      journeyFailedAtRef.current.set(order.id, Date.now());
      journeyFetchedIdsRef.current.delete(order.id);
      setJourneyByOrder((m) => ({
        ...m,
        [order.id]: { latest: { desc: "", time: "" }, events: [], fetchedAt: Date.now(), error: err?.message || "Không tra được hành trình" },
      }));
    } finally {
      journeyFetchingRef.current.delete(order.id);
      setJourneyLoadingIds((m) => {
        const n = { ...m };
        delete n[order.id];
        return n;
      });
    }
  }, []);

  // Tự tra hành trình SPX cho các đơn có mã vận đơn khi danh sách đơn tải
  // xong (đơn tra thành công chỉ tra 1 lần/phiên; đơn tra lỗi tự thử lại
  // sau 15 phút; đơn mới xuất hiện sau cũng được tra).
  // Gọi nối tiếp, cách nhau 500ms để khỏi dồn dập SPX; tối đa 10 đơn/lượt.
  useEffect(() => {
    if (!AUTO_SYNC_ENABLED) return;
    if (!orders || orders.length === 0) return;
    const targets = orders
      .filter((o) => (o.carrierTrackingCode || "").trim())
      .filter(
        (o) =>
          (o.carrierProvider || "").toUpperCase() === "SPX" ||
          (o.carrierTrackingCode || "").trim().toUpperCase().startsWith("SPX")
      )
      .filter((o) => JOURNEY_TRACKABLE_STATUSES.includes(o.status))
      .filter(
        (o) =>
          !journeyFetchedIdsRef.current.has(o.id) &&
          Date.now() - (journeyFailedAtRef.current.get(o.id) || 0) > JOURNEY_RETRY_AFTER_MS
      )
      .slice(0, JOURNEY_AUTOFETCH_MAX);
    if (targets.length === 0) return;
    let cancelled = false;
    (async () => {
      for (const o of targets) {
        if (cancelled) return;
        await fetchOrderJourney(o);
        await new Promise((r) => setTimeout(r, JOURNEY_AUTOFETCH_GAP_MS));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [orders, fetchOrderJourney, journeyRetryTick]);

  // Form Tao don moi (nut "Tao don" kieu Poscake). orderForm cu da chet tu
  // dot viet lai kieu Poscake (khai bao nhung khong modal nao dung) nen
  // thay bang state cua modal Tao don moi.
  const [createCustName, setCreateCustName] = useState("");
  const [createCustPhone, setCreateCustPhone] = useState("");
  const [createCustAddress, setCreateCustAddress] = useState("");
  const [createAddressValue, setCreateAddressValue] = useState<AddressPickerValue>(EMPTY_ADDRESS);
  const [createChannelId, setCreateChannelId] = useState("");
  const [createWarehouseId, setCreateWarehouseId] = useState("");
  const [createProductSearch, setCreateProductSearch] = useState("");
  const [createItems, setCreateItems] = useState<OrderItem[]>([]);
  const [createShippingFee, setCreateShippingFee] = useState(0);
  const [createDiscount, setCreateDiscount] = useState(0);
  const [createInternalNote, setCreateInternalNote] = useState("");
  const [createPrintNote, setCreatePrintNote] = useState("");
  const [createPaymentMethod, setCreatePaymentMethod] = useState<"COD" | "BANK_TRANSFER">("COD");
  const [createTags, setCreateTags] = useState("");
  const [createError, setCreateError] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  // State chi cho view mobile kieu Pancake cua dialog Tao don.
  // Picker san pham mo san khi mo dialog (03/12: mac dinh dong lam user
  // tuong len don tren dien thoai khong co san pham — the "San pham" chi
  // hien "So mau ma: 0" trong khi desktop hien ngay o tim kiem).
  const [createMobilePickerOpen, setCreateMobilePickerOpen] = useState(true);
  const [createMobilePayEditOpen, setCreateMobilePayEditOpen] = useState(false);
  const [createMobileNoteOpen, setCreateMobileNoteOpen] = useState(false);
  const [createMobileShipEditOpen, setCreateMobileShipEditOpen] = useState(false);

  // Tab trang thai kieu Poscake: vien thuoc co gian theo nhan, hien het 14 muc
  // trong mot hang cuon ngang + nut "∨" cuoi hang mo menu day du. Thu tu theo
  // Poscake (Tat ca ... Da nhan, Da thu tien, Dang hoan, Dang doi, Hoan 1 phan,
  // Da hoan, Da huy). "Da xoa gan day" cua Poscake khong co vi xoa cua minh
  // la vinh vien, khong co thung rac.
  const ALL_STATUS_TABS = [
    { key: "ALL", label: "Tất cả" },
    { key: "NEW", label: "Mới" },
    { key: "PENDING_STOCK", label: "Chờ hàng" },
    { key: "CONFIRMED", label: "Đã xác nhận" },
    { key: "PACKING", label: "Đang đóng hàng" },
    { key: "WAITING_SHIPPER", label: "Chờ chuyển hàng" },
    { key: "SHIPPED", label: "Đã gửi hàng" },
    { key: "RETURNING", label: "Đang hoàn hàng" },
    { key: "PARTIAL_RETURN", label: "Hoàn 1 phần" },
    { key: "RETURNED", label: "Đã hoàn hàng" },
    { key: "DELIVERED", label: "Đã nhận" },
    { key: "PAID", label: "Đã thu tiền" },
    { key: "EXCHANGING", label: "Đang đổi" },
    { key: "CANCELLED", label: "Đã hủy" },
  ];

  // Khi doi tab trang thai (vd chon tu menu "∨"), cuon hang pill toi muc dang chon.
  useEffect(() => {
    document
      .getElementById(`status-pill-${activeStatusTab}`)
      ?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
  }, [activeStatusTab]);

  // Khoảng ngày tương ứng với timeRange đang chọn (giờ địa phương của máy)
  const getActiveDateRange = (): { from: Date | null; to: Date | null } => {
    const now = new Date();
    const startOfDay = (d: Date) => {
      const x = new Date(d);
      x.setHours(0, 0, 0, 0);
      return x;
    };
    const endOfDay = (d: Date) => {
      const x = new Date(d);
      x.setHours(23, 59, 59, 999);
      return x;
    };
    switch (timeRange) {
      case "TODAY":
        return { from: startOfDay(now), to: endOfDay(now) };
      case "YESTERDAY": {
        const y = new Date(now);
        y.setDate(y.getDate() - 1);
        return { from: startOfDay(y), to: endOfDay(y) };
      }
      case "LAST_7_DAYS": {
        const f = new Date(now);
        f.setDate(f.getDate() - 6);
        return { from: startOfDay(f), to: endOfDay(now) };
      }
      case "LAST_30_DAYS": {
        const f = new Date(now);
        f.setDate(f.getDate() - 29);
        return { from: startOfDay(f), to: endOfDay(now) };
      }
      case "THIS_MONTH":
        return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: endOfDay(now) };
      case "CUSTOM": {
        if (!startDate && !endDate) return { from: null, to: null };
        return {
          from: startDate ? startOfDay(new Date(`${startDate}T00:00:00`)) : null,
          to: endDate ? endOfDay(new Date(`${endDate}T00:00:00`)) : null,
        };
      }
      default:
        return { from: null, to: null };
    }
  };

  // Nhãn hiện trên nút chọn khoảng ngày
  const timeRangeLabel = useMemo(() => {
    if (timeRange === "CUSTOM") {
      if (startDate || endDate) {
        const fmt = (s: string) => {
          const [y, m, d] = s.split("-");
          return `${d}/${m}/${y}`;
        };
        return `${startDate ? fmt(startDate) : "..."} - ${endDate ? fmt(endDate) : "..."}`;
      }
      return "Tùy chọn";
    }
    return TIME_RANGE_OPTIONS.find((o) => o.key === timeRange)?.label || "Toàn thời gian";
  }, [timeRange, startDate, endDate]);

  // Trang thai/tu khoa/khoang ngay loc phia server (fetchOrdersPage);
  // o day chi loc nguon ban (POS/Online) tren trang dang xem vi hop dong
  // server khong co tham so nguon.
  const filteredOrders = useMemo(() => {
    if (activeSource === "ALL") return orders;
    return orders.filter((order) => {
      const ch = `${order.channelId || ""} ${order.channelName || ""}`.toLowerCase();
      const isPos = ch.includes("pos") || ch.includes("quầy") || ch.includes("quay");
      return activeSource === "POS" ? isPos : !isPos;
    });
  }, [orders, activeSource]);

  const effectiveStatus =
    activeSubTab === "NEED_ACTION" ? "NEW" : activeStatusTab;
  const buildOrdersParams = useCallback(
    (pageOverride?: number, pageSizeOverride?: number) => {
      const { from, to } = getActiveDateRange();
      return {
        page: pageOverride ?? ordersPage,
        pageSize: pageSizeOverride ?? ordersPageSize,
        q: debouncedSearchQuery || undefined,
        status: effectiveStatus,
        dateFrom: from ? from.toISOString() : undefined,
        dateTo: to ? to.toISOString() : undefined,
      };
    },
    // getActiveDateRange doc timeRange/startDate/endDate tu closure
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ordersPage, ordersPageSize, debouncedSearchQuery, effectiveStatus, timeRange, startDate, endDate]
  );
  const refetchOrdersPage = useCallback(() => {
    void fetchOrdersPage(buildOrdersParams());
  }, [fetchOrdersPage, buildOrdersParams]);

  // Doi bo loc -> ve trang 1 (giu nguyen don da chon xuyen trang/loc).
  useEffect(() => {
    setOrdersPage(1);
  }, [effectiveStatus, debouncedSearchQuery, timeRange, startDate, endDate, ordersPageSize]);

  const ordersFirstLoadRef = useRef(true);
  useEffect(() => {
    // Lan dau mo tab: tai ngay, khong cho debounce (du lieu tai truoc
    // hien san, ban nay lam moi nen). Doi loc sau do moi debounce
    // ngan de doi loc + reset trang khong ban 2 request.
    if (ordersFirstLoadRef.current) {
      ordersFirstLoadRef.current = false;
      void fetchOrdersPage(buildOrdersParams());
      return;
    }
    const t = window.setTimeout(() => {
      void fetchOrdersPage(buildOrdersParams());
    }, 120);
    return () => window.clearTimeout(t);
  }, [fetchOrdersPage, buildOrdersParams]);

  // Dem theo trang thai tu metadata server; backend cu chua co thi dem
  // tren trang dang xem (duong lui tuong thich).
  const countsByStatus = useMemo(() => {
    if (Object.keys(ordersPageMeta.counts).length > 0) {
      return { ALL: ordersPageMeta.total, ...ordersPageMeta.counts };
    }
    const counts: Record<string, number> = { ALL: ordersPageMeta.total || orders.length };
    for (const o of orders) counts[o.status] = (counts[o.status] || 0) + 1;
    return counts;
  }, [orders, ordersPageMeta.counts, ordersPageMeta.total]);

  const selectedOrderIdSet = useMemo(
    () => new Set(selectedOrderIds),
    [selectedOrderIds]
  );
  // Chỉ đếm/xử lý các ID còn tồn tại trong dữ liệu đơn hiện tại. Lựa chọn
  // không bị mất khi lọc/tìm kiếm khiến một số đơn đã chọn tạm thời ẩn đi.
  // Don da chon lay tu cache theo id: chon xuyen trang/loc, refresh
  // trang khong lam mat don dang chon de day/in.
  const selectedOrders = useMemo(
    () =>
      selectedOrderIds
        .map((id) => ordersById[id])
        .filter((o): o is Order => !!o),
    [selectedOrderIds, ordersById]
  );
  const selectedCount = selectedOrders.length;
  const selectedFilteredCount = filteredOrders.filter((o) =>
    selectedOrderIdSet.has(o.id)
  ).length;
  const allFilteredSelected =
    filteredOrders.length > 0 && selectedFilteredCount === filteredOrders.length;

  const toggleSelectOrder = (id: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedOrderIds((prev) =>
        Array.from(new Set([...prev, ...filteredOrders.map((o) => o.id)]))
      );
    } else {
      setSelectedOrderIds([]);
    }
  };

  // Nút "Chọn đơn" chỉ bật/tắt nhóm đang lọc, không làm mất các đơn đã
  // chọn nhưng đang bị ẩn bởi bộ lọc/tìm kiếm.
  const handleToggleFilteredSelection = () => {
    if (allFilteredSelected) {
      const filteredIds = new Set(filteredOrders.map((o) => o.id));
      setSelectedOrderIds((prev) => prev.filter((id) => !filteredIds.has(id)));
    } else {
      handleSelectAll(true);
    }
  };

  // Huy hieu nha mang kieu Poscake: vien thuoc mau nhat + chu mau dam theo nha mang
  // (Vinaphone xanh duong, Mobifone xanh ngoc, Viettel do, khac xam).
  const renderSimCarrierBadge = (phone: string) => {
    if (!phone) return null;
    const carrier = detectCarrier(phone);
    const pill =
      "px-1.5 py-0.5 rounded-md text-xs whitespace-nowrap select-none shrink-0";
    switch (carrier) {
      case "Viettel":
        return <span className={`${pill} bg-[#FFF1F0] text-[#F5222D]`}>Viettel</span>;
      case "Vinaphone":
        return <span className={`${pill} bg-[#E6F4FF] text-[#0050B3]`}>Vinaphone</span>;
      case "Mobifone":
        return <span className={`${pill} bg-[#E6FFFB] text-[#08979C]`}>Mobifone</span>;
      case "Vietnamobile":
        return <span className={`${pill} bg-[#F5F5F7] text-[#595959]`}>Vietnamobile</span>;
      default:
        return <span className={`${pill} bg-[#F5F5F7] text-[#595959]`}>Khác</span>;
    }
  };

  // Kiem tra du thong tin day don (SDT + dia chi + san pham) cho tung don
  // dang chon — hien ngay trong modal truoc khi bam xac nhan.
  const [validateOrderForCarrier, setValidateOrderForCarrier] = useState<
    | ((o: Order) => { ok: boolean; missing: string[]; missingLabels: string[] })
    | null
  >(null);
  useEffect(() => {
    if (selectedCount === 0 || validateOrderForCarrier) return;
    let cancelled = false;
    void import("@/lib/orderShippingValidation").then((m) => {
      if (!cancelled) setValidateOrderForCarrier(() => m.validateOrderForCarrier);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedCount, validateOrderForCarrier]);
  const pushChecks = selectedOrders.map((o) => ({
    order: o,
    check: validateOrderForCarrier
      ? validateOrderForCarrier(o)
      : { ok: true, missing: [] as string[], missingLabels: [] as string[] },
  }));
  const pushableCount = pushChecks.filter(({ check }) => check.ok).length;

  // Lay dung cac don vua day de in nhan. Trang don hang dung phan trang
  // server nen state.orders (danh sach day du) co the rong/cu; phai lay tu
  // cache ordersById + trang dang xem + ban chup truoc khi day, dong thoi
  // gan ma van don bulkPushToCarrier vua tao/tra ve.
  const getPushedLabelPrintTargets = (
    pushed: Array<{ orderId: string; code: string; trackingCode?: string }>,
    ordersBeforePush: Order[]
  ): Order[] => {
    if (selectedCarrier !== "SPX") return [];
    const state = useCrmStore.getState();
    const byId = new Map<string, Order>();
    for (const o of [
      ...ordersBeforePush,
      ...state.orders,
      ...state.ordersPageItems,
      ...Object.values(state.ordersById),
    ]) {
      byId.set(o.id, o);
    }
    return pushed
      .map((p): Order | null => {
        const base = byId.get(p.orderId);
        if (!base) return null;
        return {
          ...base,
          status: "WAITING_SHIPPER" as Order["status"],
          carrierProvider: "SPX" as Order["carrierProvider"],
          carrierTrackingCode: p.trackingCode || base.carrierTrackingCode || "",
        };
      })
      .filter(
        (o): o is Order =>
          !!o &&
          (o.carrierTrackingCode || "").trim().toUpperCase().startsWith("SPX") &&
          o.status !== "CANCELLED" &&
          o.status !== "RETURNED"
      );
  };

  const openPushedLabelPrint = (targets: Order[]) => {
    if (targets.length === 0) {
      showToast("Chưa lấy được nhãn của đơn vừa đẩy. Bấm In đơn để thử lại.");
      return;
    }
    // Cho dialog truoc dong han roi moi mo modal in (tranh 2 dialog chong
    // nhau giu focus). Van la tu dong chuyen thang sang in.
    window.setTimeout(() => setLabelPrintOrders(targets), 100);
  };

  // Xu ly gui don hang sang DVVC. Thanh cong toan bo: chuyen thang sang
  // modal in nhan SPX, khong hien hop ket qua bat bam Dong. Co loi mot
  // phan: hien loi ro rang, dong thoi co nut in ngay cac don thanh cong.
  const handleConfirmPushToCarrier = async () => {
    if (selectedCount === 0) return;
    const ordersBeforePush = selectedOrders;
    const result = await bulkPushToCarrier(
      ordersBeforePush.map((o) => o.id),
      selectedCarrier,
      { carrierNote, allowMutualCheck: spxMutualCheck, allowPartialDelivery: spxPartialDelivery }
    );
    // Hiện rõ đồng kiểm + phí SPX trả về (nếu có) ngay cả khi thành
    // công toàn bộ và app chuyển thẳng sang in nhãn.
    if (selectedCarrier === "SPX") {
      const created = result.pushed.filter(
        (p) => typeof p.allowMutualCheck === "boolean"
      );
      if (created.length > 0) {
        const fees = created
          .map((p) => p.mutualCheckFee)
          .filter((f): f is number => typeof f === "number");
        const feeText =
          fees.length > 0
            ? ` Phí đồng kiểm SPX trả về: ${fees
                .reduce((sum, f) => sum + f, 0)
                .toLocaleString("vi-VN")}đ/${created.length} đơn.`
            : "";
        const verifyText = created
          .map((p) => p.verifyMismatch)
          .filter(Boolean)
          .join(" ");
        const partialOnCount = created.filter(
          (p) => p.allowPartialDelivery === true
        ).length;
        const partialNotes = Array.from(
          new Set(created.map((p) => p.partialDeliveryNote).filter(Boolean))
        ).join(" ");
        showToast(
          (partialOnCount > 0
            ? `Đã gửi yêu cầu Giao một phần SPX cho ${partialOnCount} đơn: khách nhận một phần, phần còn lại hoàn về. Bưu tá sẽ gọi xác nhận, anh điều chỉnh COD trong 5 phút sau cuộc gọi. `
            : "") +
          (partialNotes ? `${partialNotes} ` : "") +
          (spxMutualCheck
            ? `Đã gửi yêu cầu Đồng kiểm SPX cho ${created.length} đơn: khách được xem hàng, không cho thử.${feeText}`
            : `Đã gửi yêu cầu tắt Đồng kiểm SPX cho ${created.length} đơn: khách không xem hàng trước khi nhận.`) +
            (verifyText ? ` ${verifyText}` : "")
        );
      }
    }
    setPushResult(result);
    setSelectedOrderIds(result.blocked.map((b) => b.orderId));
    setIsCarrierModalOpen(false);
    const targets = getPushedLabelPrintTargets(result.pushed, ordersBeforePush);
    pendingLabelPrintOrdersRef.current = targets.length > 0 ? targets : null;
    if (result.pushed.length > 0 && result.blocked.length === 0 && targets.length > 0) {
      pendingLabelPrintOrdersRef.current = null;
      openPushedLabelPrint(targets);
      return;
    }
    setIsPushResultOpen(true);
  };

  const handlePrintPushedLabels = () => {
    const targets =
      pendingLabelPrintOrdersRef.current ||
      (pushResult ? getPushedLabelPrintTargets(pushResult.pushed, []) : []);
    pendingLabelPrintOrdersRef.current = null;
    setIsPushResultOpen(false);
    openPushedLabelPrint(targets);
  };

  // Dong hop ket qua (loi mot phan/toan bo): neu co don thanh cong thi
  // van chuyen sang in cac don do, khong lam mat danh sach.
  const handlePushResultOpenChange = (open: boolean) => {
    setIsPushResultOpen(open);
    if (open) return;
    const targets = pendingLabelPrintOrdersRef.current;
    pendingLabelPrintOrdersRef.current = null;
    if (targets && targets.length > 0) openPushedLabelPrint(targets);
  };

  // Bấm mã đơn thì sao chép mã (như Poscake), bấm tên khách mới mở chi tiết.
  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    showToast(`Đã sao chép mã #${code}`);
  };

  // Sao chep ma van don that cua don (dung cho cot Hanh trinh): clipboard
  // API + fallback textarea nhu handleCopyCode; bao toast + hien tick xanh.
  const handleCopyTrackingCode = async (orderId: string, tracking: string) => {
    const code = (tracking || "").trim();
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopiedTrackingId(orderId);
    setTimeout(() => setCopiedTrackingId((cur) => (cur === orderId ? null : cur)), 2000);
    showToast(`Đã sao chép mã vận đơn ${code}`);
  };

  // Bấm SĐT ở cột SĐT thì sao chép số (như sao chép mã vận đơn): clipboard
  // API + fallback textarea; copy số gốc (chỉ chữ số) để dán thẳng vào
  // trình quay số/tin nhắn; báo toast + hiện tick xanh 2 giây.
  const handleCopyPhone = async (orderId: string, phone: string) => {
    const digits = (phone || "").replace(/[^0-9+]/g, "").trim();
    if (!digits) return;
    try {
      await navigator.clipboard.writeText(digits);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = digits;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopiedPhoneId(orderId);
    setTimeout(() => setCopiedPhoneId((cur) => (cur === orderId ? null : cur)), 2000);
    showToast(`Đã sao chép số điện thoại ${digits}`);
  };

  // Xóa đơn vĩnh viễn (từ menu trạng thái): server DELETE đã tự hoàn kho
  // khi đơn chưa hủy; đơn đã hủy thì không hoàn kho lần nữa.
  const handleConfirmDelete = async () => {
    const target = orderToDelete;
    if (!target) return;
    const code = target.code || (target as any).orderCode || target.id;
    setIsDeleting(true);
    try {
      const ok = await deleteOrder(target.id);
      if (ok) {
        setSelectedOrderIds((prev) => prev.filter((id) => id !== target.id));
        showToast(`Đã xóa đơn #${code}`);
      } else {
        showToast("Không xóa được đơn — thử lại sau");
      }
    } finally {
      setIsDeleting(false);
      setOrderToDelete(null);
    }
  };

  // Tạo đơn trùng lặp: đơn mới thật qua POST /api/orders (mã mới = max+1,
  // trạng thái Mới), sao chép khách / sản phẩm (giá theo danh mục hiện tại)
  // / địa chỉ / ghi chú / thẻ / kênh, GIỮ phí ship + giảm giá. Không sao
  // chép hãng VC + mã vận đơn, đã in, thông tin thanh toán. LƯU Ý: đơn mới
  // là đơn bán thật nên POST trừ tồn kho lần nữa.
  const handleConfirmDuplicate = async () => {
    const src = orderToDuplicate;
    if (!src) return;
    const srcCode = src.code || (src as any).orderCode || src.id;
    setIsDuplicating(true);
    try {
      const dropped: string[] = [];
      const items = (src.items || [])
        .map((it) => {
          const prod = products.find((p) => p.id === it.productId || p.sku === it.sku);
          if (!prod) {
            dropped.push(it.productName || it.sku);
            return null;
          }
          const variant = it.variantId
            ? (prod.variants || []).find((v) => v.id === it.variantId)
            : undefined;
          const unitPrice = variant ? variant.price : prod.basePrice;
          return {
            productId: prod.id,
            variantId: it.variantId,
            productName: prod.name,
            sku: variant ? variant.sku : prod.sku,
            quantity: it.quantity,
            unitPrice,
            totalPrice: unitPrice * it.quantity,
            weightGrams: it.weightGrams ?? prod.weightGrams,
          };
        })
        .filter(Boolean);
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: src.customerId,
          customerName: src.customerName,
          customerPhone: src.customerPhone,
          customerAddress: src.customerAddress || src.fullAddress || "",
          items,
          shippingFee: src.shippingFee ?? 0,
          discount: src.discount ?? 0,
          warehouseId: (warehouses || []).some((w) => w.id === src.warehouseId) ? src.warehouseId : ((warehouses || []).find((w) => w.isDefault) || (warehouses || [])[0])?.id || "",
          internalNote: sanitizeInternalNote(src.internalNote) || "",
          printNote: src.printNote || "",
          paymentMethod: "COD",
          transferAmount: 0,
          surcharge: src.surcharge || 0,
          orderSource: "duplicate",
          channelId: src.channelId,
          channelName: src.channelName,
          pageId: src.pageId,
          pageName: src.pageName,
        }),
      });
      const json = await res.json();
      if (!json.success || !json.data) {
        throw new Error(json.error || "Không tạo được đơn trùng lặp");
      }
      const newOrder = json.data as Order;
      // POST mặc định carrierProvider = GHN — đơn mới chưa đẩy ĐVVC nên
      // xóa hãng VC để cột VC không hiện logo nhầm.
      await updateOrderInfo(newOrder.id, { carrierProvider: undefined });
      refetchOrdersPage();
      const newCode = newOrder.orderCode || (newOrder as any).code || newOrder.id;
      setOrderToDuplicate(null);
      setSelectedOrderToEdit({ ...newOrder, carrierProvider: undefined });
      showToast(
        `Đã tạo đơn ${newCode} từ đơn ${srcCode}` +
          (dropped.length > 0 ? ` — đã bỏ: ${dropped.join(", ")} (không còn bán)` : "")
      );
    } catch (e: any) {
      showToast(`Không tạo được đơn trùng lặp: ${e.message || "lỗi không rõ"}`);
    } finally {
      setIsDuplicating(false);
    }
  };

  // --- Tao don moi (nut "Tao don" kieu Poscake) ---
  // Kenh mac dinh: Trang Gia vi Kinh Mon (pageId mac dinh cua app, cung
  // cach lay mac dinh nhu cac cho khac trong store); neu khong thay thi
  // kenh Facebook dau tien, roi kenh dau tien trong danh sach.
  const getDefaultCreateChannel = () => {
    const list = channels || [];
    return (
      list.find((c: any) => c.id === "fb_1268198526371807" || c.externalId === "1268198526371807") ||
      list.find((c: any) => (c.platform || "").toString().toUpperCase() === "FACEBOOK") ||
      list[0] ||
      null
    );
  };
  const resetCreateForm = () => {
    const defCh = getDefaultCreateChannel();
    const defWh = (warehouses || []).find((w) => w.isDefault) || (warehouses || [])[0];
    setCreateCustName("");
    setCreateCustPhone("");
    setCreateCustAddress("");
    setCreateAddressValue(EMPTY_ADDRESS);
    setCreateChannelId(defCh ? defCh.id : "");
    setCreateWarehouseId(defWh ? defWh.id : "");
    setCreateProductSearch("");
    setCreateItems([]);
    setCreateShippingFee(0);
    setCreateDiscount(0);
    setCreateInternalNote("");
    setCreatePrintNote("");
    setCreatePaymentMethod("COD");
    setCreateTags("");
    setCreateError("");
  };
  const openCreateOrderModal = () => {
    resetCreateForm();
    setIsModalOpen(true);
  };

  // Tim san pham trong modal Tao don: cung cach cham diem nhu luong tao
  // don tu hoi thoai (PosOrderRightColumn) — uu tien SKU/bien the khop
  // chinh xac, roi moi den ten san pham.
  const createMatchingItems = useMemo(() => {
    const query = createProductSearch.trim().toLowerCase();
    if (!query) return [];
    interface CreateSearchResult {
      product: Product;
      variant?: ProductVariant;
      key: string;
      sku: string;
      displayName: string;
      subText: string;
      price: number;
      stock?: number;
      score: number;
    }
    const results: CreateSearchResult[] = [];
    products.forEach((p) => {
      // Chi cho chon san pham dang ban; san pham INACTIVE (vd placeholder
      // import cho san pham da xoa) khong duoc dua vao don.
      if ((p as any).status === "INACTIVE") return;
      if (p.variants && p.variants.length > 0) {
        p.variants.forEach((v) => {
          const vSku = (v.sku || "").trim().toLowerCase();
          const vName = (v.name || "").trim().toLowerCase();
          const pName = (p.name || "").trim().toLowerCase();
          const pSku = (p.sku || "").trim().toLowerCase();
          let score = 0;
          if (vSku === query) score = 100;
          else if (vSku.startsWith(query)) score = 90;
          else if (vName === query) score = 85;
          else if (vSku.includes(query)) score = 70;
          else if (vName.includes(query)) score = 60;
          else if (pSku === query) score = 50;
          else if (pName.includes(query)) score = 30;
          if (score > 0) {
            results.push({
              product: p,
              variant: v,
              key: `${p.id}_${v.id}`,
              sku: v.sku,
              displayName: `${p.name} - ${v.name}`,
              subText: `Mã mẫu: ${v.sku}${v.barcode ? ` | Vạch: ${v.barcode}` : ""}`,
              price: v.price || p.basePrice || 0,
              stock: v.availableStock ?? v.stock ?? p.availableStock,
              score,
            });
          }
        });
      } else {
        const pSku = (p.sku || "").trim().toLowerCase();
        const pName = (p.name || "").trim().toLowerCase();
        let score = 0;
        if (pSku === query) score = 100;
        else if (pSku.startsWith(query)) score = 90;
        else if (pName === query) score = 85;
        else if (pSku.includes(query)) score = 70;
        else if (pName.includes(query)) score = 40;
        if (score > 0) {
          results.push({
            product: p,
            variant: undefined,
            key: p.id,
            sku: p.sku,
            displayName: p.name,
            subText: `Mã: ${p.sku}${p.barcode ? ` | Vạch: ${p.barcode}` : ""}`,
            price: p.basePrice || 0,
            stock: p.availableStock,
            score,
          });
        }
      }
    });
    return results.sort((a, b) => b.score - a.score).slice(0, 8);
  }, [products, createProductSearch]);

  // Them/sua/xoa dong san pham trong modal Tao don: cung logic nhu
  // OrderPancakeDetailModal.handleAddProduct (tang so luong neu da co).
  const handleCreateAddProduct = (prod: Product, variant?: ProductVariant) => {
    // Ten mon = ten goc trong kho, KHONG gan " (ten bien the)".
    const targetName = prod.name;
    const targetSku = variant ? variant.sku : prod.sku;
    const targetPrice = variant ? Number(variant.price) || 0 : prod.basePrice || 0;
    const targetId = variant ? `${prod.id}_${variant.id}` : prod.id;
    const existingIdx = createItems.findIndex(
      (it) => it.sku === targetSku && (it.productId === targetId || it.productId === prod.id)
    );
    if (existingIdx >= 0) {
      const updated = [...createItems];
      updated[existingIdx].quantity += 1;
      updated[existingIdx].totalPrice = updated[existingIdx].quantity * updated[existingIdx].unitPrice;
      setCreateItems(updated);
    } else {
      setCreateItems([
        ...createItems,
        {
          id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          productId: prod.id,
          variantId: variant?.id,
          productName: targetName,
          sku: targetSku,
          quantity: 1,
          unitPrice: targetPrice,
          totalPrice: targetPrice,
          weightGrams: variant?.weightGrams || prod.weightGrams || 200,
        },
      ]);
    }
    setCreateProductSearch("");
  };
  const handleCreateUpdateItemQty = (idx: number, newQty: number) => {
    if (newQty <= 0) {
      setCreateItems(createItems.filter((_, i) => i !== idx));
      return;
    }
    const updated = [...createItems];
    updated[idx].quantity = newQty;
    updated[idx].totalPrice = newQty * updated[idx].unitPrice;
    setCreateItems(updated);
  };
  const handleCreateUpdateItemPrice = (idx: number, newPrice: number) => {
    const updated = [...createItems];
    const safePrice = Math.max(0, newPrice);
    updated[idx].unitPrice = safePrice;
    updated[idx].totalPrice = safePrice * updated[idx].quantity;
    setCreateItems(updated);
  };
  const handleCreateRemoveItem = (idx: number) => {
    setCreateItems(createItems.filter((_, i) => i !== idx));
  };

  const createSubtotal = useMemo(
    () => createItems.reduce((s, it) => s + (it.unitPrice || 0) * (it.quantity || 1), 0),
    [createItems]
  );
  const createTotal = Math.max(0, createSubtotal + (createShippingFee || 0) - (createDiscount || 0));
  const createPaymentSummary = getOrderPaymentSummary({
    totalAmount: createTotal,
    transferAmount: createPaymentMethod === "BANK_TRANSFER" ? createTotal : 0,
  });

  // Luu don moi: giong luong nhan ban (POST /api/orders truc tiep, ma moi
  // = max+1, trang thai Moi, tru kho). Don moi chua day DVVC nen xoa
  // carrierProvider mac dinh (GHN) de cot VC khong hien logo nham.
  // Cho phep luu don chua co san pham de them/sua sau trong modal chi tiet.
  const handleConfirmCreate = async () => {
    if (!createCustName.trim() && !createCustPhone.trim()) {
      setCreateError("Nhập tên khách hàng hoặc số điện thoại.");
      return;
    }
    setIsCreating(true);
    try {
      const ch = (channels || []).find((c: any) => c.id === createChannelId) || getDefaultCreateChannel();
      const pageId = ch
        ? ch.externalId && /^\d+$/.test(String(ch.externalId))
          ? String(ch.externalId)
          : ch.id.startsWith("fb_")
            ? ch.id.slice(3)
            : ""
        : "";
      const tags = createTags.split(",").map((t) => t.trim()).filter(Boolean);
      const items = createItems.map((it) => ({
        productId: it.productId,
        variantId: it.variantId,
        productName: it.productName,
        sku: it.sku,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        totalPrice: it.totalPrice,
        weightGrams: it.weightGrams,
      }));
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: `cust_${Date.now()}`,
          customerName: createCustName.trim(),
          customerPhone: createCustPhone.trim(),
          customerAddress: createCustAddress.trim(),
          province: createAddressValue.province,
          district: createAddressValue.district,
          ward: createAddressValue.ward,
          detailAddress: createAddressValue.detail,
          items,
          shippingFee: createShippingFee || 0,
          discount: createDiscount || 0,
          warehouseId: createWarehouseId || ((warehouses || []).find((w) => w.isDefault) || (warehouses || [])[0])?.id || "",
          internalNote: sanitizeInternalNote(createInternalNote.trim()) || "",
          printNote: createPrintNote.trim(),
          paymentMethod: createPaymentMethod,
          transferAmount: createPaymentMethod === "BANK_TRANSFER" ? createTotal : 0,
          orderSource: "manual",
          // Khong gui channelId gia khi chua chon kenh — server se dung
          // Trang Facebook chinh dang ket noi (khong tao kenh ao).
          channelId: ch?.id || undefined,
          channelName: ch?.name || "Fanpage Facebook",
          pageId,
          pageName: ch?.name || "Fanpage Facebook",
          tags,
        }),
      });
      const json = await res.json();
      if (!json.success || !json.data) {
        throw new Error(json.error || "Không tạo được đơn hàng");
      }
      const newOrder = json.data as Order;
      await updateOrderInfo(newOrder.id, { carrierProvider: undefined });
      refetchOrdersPage();
      const newCode = newOrder.orderCode || (newOrder as any).code || newOrder.id;
      setIsModalOpen(false);
      resetCreateForm();
      setSelectedOrderToEdit({ ...newOrder, carrierProvider: undefined });
      showToast(`Đã tạo đơn ${newCode}`);
    } catch (e: any) {
      setCreateError(`Không tạo được đơn hàng: ${e.message || "lỗi không rõ"}`);
    } finally {
      setIsCreating(false);
    }
  };

  // Xuất file Excel tất cả thông tin đơn hàng
  const handleExportExcel = async () => {
    // Xuat theo bo loc server (toi da 200 don dau), khong chi trang dang xem.
    const exportOrders = await fetchOrdersPage(buildOrdersParams(1, 200), {
      mergeOnly: true,
    });
    const rowsSource = exportOrders.length > 0 ? exportOrders : filteredOrders;
    if (rowsSource.length === 0) {
      alert("Không có đơn hàng nào trong bộ lọc hiện tại để xuất Excel!");
      return;
    }

    const exportRows = rowsSource.map((o) => {
      const code = o.code || (o as any).orderCode || `#DH-${o.id.slice(-4)}`;
      return {
        "Mã đơn hàng": code,
        "Khách hàng": o.customerName,
        "Nguồn đơn": orderSourceLabel(o),
        "Số điện thoại": o.customerPhone || "",
        "Nhà mạng": o.customerPhone ? detectCarrier(o.customerPhone) : "",
        "Địa chỉ giao hàng": o.customerAddress || o.fullAddress || "",
        "Sản phẩm": o.items?.map((it) => `${it.productName} x ${it.quantity}`).join(", ") || "Chưa có",
        "Tiền thu hộ (COD)": o.codAmount ?? o.totalAmount ?? 0,
        "ĐVVC": hasCarrierWaybill(o) ? o.carrierProvider || "" : "",
        "Mã vận đơn": o.carrierTrackingCode || "",
        "Trạng thái": o.status === "NEW" ? "Mới" : o.status === "SHIPPED" ? "Đã gửi hàng" : o.status,
      };
    });

    const XLSX = await import("xlsx");
    const safeRows = exportRows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          key,
          typeof value === "string" && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value,
        ])
      )
    );
    const worksheet = XLSX.utils.json_to_sheet(safeRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Danh_sach_don_hang");
    // Tong hop theo nguon: moi nguon mot dong rieng — Landi
    // giavikinhmon tach khoi Facebook (anh yeu cau 24/12/2026).
    const summaryRows = summarizeOrdersBySource(rowsSource).map((r) => ({
      "Nguồn đơn": r.source,
      "Số đơn": r.orderCount,
      "Tổng tiền thu hộ (COD)": r.codTotal,
    }));
    const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
    XLSX.utils.book_append_sheet(workbook, summarySheet, "Tong_hop_theo_nguon");
    XLSX.writeFile(workbook, `FB_CRM_DonHang_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // In hóa đơn 80mm qua iframe an (giong nhan SPX): in truc tiep bang
  // window.print() se keo theo ca noi dung an cua trang (visibility:hidden
  // nhung van chiem cho) day sang trang trang. Iframe chi chua phieu nen
  // chi in dung so phieu, moi phieu 1 trang, khong co trang trang.
  // Chrome bo qua @page size:80mm auto (in ra kho Letter) nen phai do chieu
  // cao phieu that roi chen @page 80mm x Hmm vao tai lieu iframe.
  const receiptIframeRef = useRef<HTMLIFrameElement | null>(null);
  useEffect(() => {
    if (printOrders && printOrders.length > 0) {
      const t = setTimeout(() => {
        const area = document.getElementById("omnicrm-print-area");
        if (!area) {
          window.print();
          return;
        }
        try {
          const prev = {
            display: area.style.display,
            position: area.style.position,
            left: area.style.left,
            top: area.style.top,
            visibility: area.style.visibility,
          };
          area.style.display = "block";
          area.style.position = "absolute";
          area.style.left = "-10000px";
          area.style.top = "0";
          area.style.visibility = "hidden";
          let maxH = 0;
          area.querySelectorAll(".receipt-80mm").forEach((el) => {
            const h = (el as HTMLElement).getBoundingClientRect().height;
            if (h > maxH) maxH = h;
          });
          if (maxH <= 0) maxH = area.scrollHeight;
          area.style.display = prev.display;
          area.style.position = prev.position;
          area.style.left = prev.left;
          area.style.top = prev.top;
          area.style.visibility = prev.visibility;
          const hMm =
            maxH > 0 ? Math.max(50, Math.ceil((maxH * 25.4) / 96) + 2) : 150;
          const doc =
            `<!DOCTYPE html><html><head><meta charset="utf-8">` +
            `<style>@page{size:80mm ${hMm}mm;margin:0}html,body{margin:0;padding:0;background:#fff}body{width:80mm}` +
            `.receipt-80mm{page-break-after:always}.receipt-80mm:last-child{page-break-after:auto}</style>` +
            `</head><body>${area.outerHTML}</body></html>`;
          let iframe = receiptIframeRef.current;
          if (!iframe || !iframe.isConnected) {
            iframe = document.createElement("iframe");
            iframe.style.cssText =
              "position:fixed;left:0;top:0;width:0;height:0;border:0;visibility:hidden;";
            iframe.title = "In hóa đơn 80mm";
            iframe.setAttribute("sandbox", "allow-same-origin allow-modals");
            iframe.onload = () => {
              const win = iframe?.contentWindow;
              if (!win) return;
              const handler = () => {
                win.removeEventListener("afterprint", handler);
                const done = printOrdersRef.current;
                if (done.length > 0) {
                  done.forEach((o) => updateOrderInfo(o.id, { isPrinted: true }));
                  printOrdersRef.current = [];
                  setPrintOrders(null);
                  setSelectedOrderIds([]);
                }
              };
              win.addEventListener("afterprint", handler);
              win.focus();
              win.print();
            };
            document.body.appendChild(iframe);
            receiptIframeRef.current = iframe;
          }
          iframe.srcdoc = doc;
        } catch {
          window.print();
        }
      }, 200);
      return () => clearTimeout(t);
    }
  }, [printOrders]);

  // Sau khi in xong (trình duyệt vẫn bắn afterprint cả khi bấm Hủy trong hộp thoại in):
  // đánh dấu các đơn vừa in là đã in, dọn vùng in và bỏ chọn
  useEffect(() => {
    const handleAfterPrint = () => {
      const done = printOrdersRef.current;
      if (done.length > 0) {
        done.forEach((o) => {
          updateOrderInfo(o.id, { isPrinted: true });
        });
        printOrdersRef.current = [];
        setPrintOrders(null);
        setSelectedOrderIds([]);
      }
    };
    window.addEventListener("afterprint", handleAfterPrint);
    return () => window.removeEventListener("afterprint", handleAfterPrint);
  }, []);

  // In các đơn đang chọn theo mẫu phiếu 80mm (nut phu "In hóa đơn 80mm").
  const handlePrintOrders = () => {
    if (selectedCount === 0) return;
    const targets = selectedOrders;
    if (targets.length === 0) return;
    printOrdersRef.current = targets;
    setPrintOrders(targets);
  };

  // In don = in NHAN VAN DON SPX theo mau Pancake (gom, kho 100mm).
  // Chi in duoc don da co ma van don SPX; don chua co ma thi bao ro.
  const handlePrintLabelForSelected = () => {
    if (selectedCount === 0) return;
    // Đơn đã hủy/trả: mã vận đơn đã hủy ở SPX, in nhãn cũng vô dụng nên
    // loại khỏi danh sách in (giữ mã vận đơn lại để tra cứu lịch sử).
    const selected = selectedOrders;
    const cancelled = selected.filter(
      (o) =>
        (o.status === "CANCELLED" || o.status === "RETURNED") &&
        (o.carrierTrackingCode || "").trim().toUpperCase().startsWith("SPX")
    );
    const targets = selected.filter(
      (o) =>
        (o.carrierTrackingCode || "").trim().toUpperCase().startsWith("SPX") &&
        o.status !== "CANCELLED" &&
        o.status !== "RETURNED"
    );
    if (targets.length === 0) {
      if (cancelled.length > 0) {
        showToast("Đơn đã hủy, mã vận đơn đã hủy ở SPX nên không in được nhãn.");
      } else {
        showToast("Đơn đã chọn chưa có mã vận đơn SPX nên chưa in được nhãn. Đẩy đơn sang SPX trước.");
      }
      return;
    }
    const skipped = selectedCount - targets.length;
    if (cancelled.length > 0) {
      showToast(`Có ${cancelled.length} đơn đã hủy (mã vận đơn đã hủy ở SPX) nên không in nhãn.`);
    } else if (skipped > 0) {
      showToast(`Có ${skipped} đơn chưa có mã vận đơn SPX nên không in nhãn.`);
    }
    setLabelPrintOrders(targets);
  };

  // In hoa don 80mm cho 1 don (nut phu trong menu dong).
  const handlePrintReceiptForOrder = (o: Order) => {
    printOrdersRef.current = [o];
    setPrintOrders([o]);
  };

  // ---------- Helper rieng cho danh sach don mobile kieu Pancake ----------
  // Logo shop tren the don: avatar cua kenh (Trang) cua don; khong co thi null
  // (hien icon Store). Khong hardcode ten/logo shop.
  const shopLogoFor = (o: Order): string => {
    const ch = (channels || []).find((c: any) => c.id === o.channelId);
    return (ch?.avatar || "").trim();
  };
  // Gio tao don dang HH:MM (mau chi hien gio, khong hien ngay).
  const orderTimeStr = (o: Order): string => {
    const d = o.createdAt ? new Date(o.createdAt) : null;
    if (!d || Number.isNaN(d.getTime())) return "";
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  // Ngay gio tao don dang "HH:MM DD/MM" cho cot Thoi gian o bang desktop.
  const orderDateTimeStr = (o: Order): string => {
    const d = o.createdAt ? new Date(o.createdAt) : null;
    if (!d || Number.isNaN(d.getTime())) return "";
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
  };
  // Tom tat san pham kieu Pancake: "Chua co san pham" / "Nhieu san pham (n)" /
  // "Ten xSL" khi chi co 1 mat hang.
  const productSummaryText = (o: Order): string => {
    const items = o.items || [];
    if (items.length === 0) return "Chưa có sản phẩm";
    if (items.length === 1) return `${items[0].productName} ×${items[0].quantity}`;
    return `Nhiều sản phẩm (${items.length})`;
  };
  // Don vi van chuyen tren the: ten hang, hoac "Chua co DVVC" khi don trong.
  const carrierLabelFor = (o: Order): string =>
    hasCarrierWaybill(o) ? o.carrierProvider || "Chưa có ĐVVC" : "Chưa có ĐVVC";
  // Cac muc trong menu doi trang thai (dung chung cho pill trang thai tren the
  // va nut "Trang thai" duoi the): doi trang thai, huy, xoa, in nhan SPX,
  // in hoa don, tao trung lap. Khong doi logic nao.
  const statusMenuItems = (o: Order) => (
    <>
      {o.status !== "CANCELLED" && (
        <>
          {ORDER_STATUS_ORDER.filter((key) => ALLOWED_STATUS_TRANSITIONS[o.status]?.includes(key)).map((key) => (
            <DropdownMenuItem
              key={key}
              onSelect={() => updateOrderStatus(o.id, key)}
              className={`cursor-pointer justify-between ${o.status === key ? "font-medium" : ""}`}
            >
              <span>{ORDER_STATUS_LABELS[key]}</span>
              {o.status === key && <Check />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
        </>
      )}
      {o.status !== "CANCELLED" && canCancelOrder(o.status) && (
        <DropdownMenuItem
          onSelect={() => setOrderToCancel(o)}
          className="cursor-pointer text-destructive focus:bg-destructive/10 focus:text-destructive"
        >
          <XCircle />
          <span>Hủy đơn</span>
        </DropdownMenuItem>
      )}
      {canDeleteOrder(o) && (
      <DropdownMenuItem
        onSelect={() => setOrderToDelete(o)}
        className="cursor-pointer text-destructive focus:bg-destructive/10 focus:text-destructive"
      >
        <Trash2 />
        <span>Xóa đơn</span>
      </DropdownMenuItem>
      )}
      {o.status !== "CANCELLED" &&
        o.status !== "RETURNED" &&
        (o.carrierTrackingCode || "")
          .trim()
          .toUpperCase()
          .startsWith("SPX") && (
          <DropdownMenuItem
            onSelect={() => setLabelPrintOrders([o])}
            className="cursor-pointer"
          >
            <Printer />
            <span>In nhãn vận đơn SPX</span>
          </DropdownMenuItem>
        )}
      <DropdownMenuItem
        onSelect={() => handlePrintReceiptForOrder(o)}
        className="cursor-pointer"
      >
        <Printer />
        <span>In hóa đơn 80mm</span>
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => setOrderToDuplicate(o)}
        className="cursor-pointer"
      >
        <Copy />
        <span>Tạo trùng lặp</span>
      </DropdownMenuItem>
    </>
  );
  // Nhan cua tab trang thai dang chon (hien trong pill xanh mobile).
  const activeStatusLabel =
    ALL_STATUS_TABS.find((t) => t.key === activeStatusTab)?.label || "Tất cả";

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-muted text-foreground select-none overflow-hidden px-3 md:px-4 py-3 gap-3">
      {/* MOBILE kieu Pancake: header (hamburger + "Don hang" + quet ma vach /
          loc / tim kiem). Chi hien duoi md; desktop giu nguyen. */}
      <div className="md:hidden shrink-0 flex items-center gap-1 px-1 pt-1">
        <HoverDropdownMenu
          trigger={
            <button
              type="button"
              aria-label="Menu"
              className="w-10 h-10 flex items-center justify-center text-foreground"
            >
              <Menu className="w-6 h-6" />
            </button>
          }
          align="start"
          contentClassName="w-56"
        >
          <DropdownMenuItem
            onSelect={() => { window.location.href = "/products"; }}
            className="cursor-pointer"
          >
            <Package />
            <span>Kho &amp; Hàng</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => { window.location.href = "/customers"; }}
            className="cursor-pointer"
          >
            <Users />
            <span>Khách hàng</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => { window.location.href = "/pages"; }}
            className="cursor-pointer"
          >
            <Layers />
            <span>Gộp trang</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => { window.location.href = "/reports"; }}
            className="cursor-pointer"
          >
            <Scale />
            <span>Đối soát</span>
          </DropdownMenuItem>
        </HoverDropdownMenu>
        <h1 className="text-[20px] font-semibold text-foreground flex-1 min-w-0">Đơn hàng</h1>
        {/* Nut quet ma vach da bo 03/12 (dinh chinh: chi giu chuc nang co
            ban cua app web; app web khong co quet ma vach). */}
        <button
          type="button"
          aria-label="Lọc trạng thái"
          onClick={() => setMobileStatusOpen((v) => !v)}
          className="w-10 h-10 flex items-center justify-center text-foreground relative"
        >
          <Filter className="w-6 h-6" />
          {activeStatusTab !== "ALL" && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#0071E3]" />
          )}
        </button>
        <button
          type="button"
          aria-label="Tìm kiếm"
          onClick={() => setMobileSearchOpen((v) => !v)}
          className="w-10 h-10 flex items-center justify-center text-foreground"
        >
          <Search className="w-6 h-6" />
        </button>
        <HoverDropdownMenu
          trigger={
            <button
              type="button"
              aria-label="Lọc theo ngày"
              title={`Lọc theo ngày: ${timeRangeLabel}`}
              className="w-10 h-10 flex items-center justify-center text-foreground relative"
            >
              <Calendar className="w-6 h-6" />
              {timeRange !== "ALL" && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#0071E3]" />
              )}
            </button>
          }
          align="end"
          contentClassName="w-64"
        >
          {TIME_RANGE_OPTIONS.map((opt) => (
            <DropdownMenuItem
              key={opt.key}
              onSelect={() => setTimeRange(opt.key)}
              className={`cursor-pointer justify-between ${
                timeRange === opt.key ? "font-medium" : ""
              }`}
            >
              <span>{opt.label}</span>
              {timeRange === opt.key && <Check />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <div className="px-2 pb-2 pt-1 space-y-2">
            <div className="px-1 text-[11px] font-medium text-muted-foreground">Tùy chọn khoảng ngày</div>
            <div className="flex items-center space-x-2 px-1">
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-8 min-w-0 flex-1 text-xs"
              />
              <span className="text-muted-foreground shrink-0">→</span>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-8 min-w-0 flex-1 text-xs"
              />
            </div>
            <DropdownMenuItem
              onSelect={() => {
                if (startDate || endDate) setTimeRange("CUSTOM");
              }}
              className="cursor-pointer justify-center rounded-md bg-primary font-medium text-primary-foreground focus:bg-primary/90 focus:text-primary-foreground"
            >
              Áp dụng
            </DropdownMenuItem>
          </div>
        </HoverDropdownMenu>
      </div>
      {/* MOBILE: o tim chi hien khi bam icon kinh lup o header. */}
      {mobileSearchOpen && (
        <div className="md:hidden relative shrink-0">
          <Input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Tìm đơn hàng"
          placeholder="Tìm đơn hàng"
            autoFocus
            className="h-10 pr-9 text-[14px] bg-card"
          />
          <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      )}
      {/* MOBILE kieu Pancake: "Trang thai don hang v" + pill xanh hien loc dang chon.
          Bam pill ve lai "Tat ca". Menu doi loc dung lai menu trang thai co san. */}
      {mobileStatusOpen && (
        <div className="md:hidden shrink-0 flex items-center gap-2.5 px-1">
          <HoverDropdownMenu
            trigger={
              <button
                type="button"
                className="flex items-center gap-1.5 text-[15px] text-foreground"
              >
                Trạng thái đơn hàng
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              </button>
            }
            align="start"
            contentClassName="w-56"
          >
            {ALL_STATUS_TABS.map((tab) => {
              const count = countsByStatus[tab.key] ?? 0;
              const isActive = activeStatusTab === tab.key;
              return (
                <DropdownMenuItem
                  key={tab.key}
                  onSelect={() => setActiveStatusTab(tab.key)}
                  className={`cursor-pointer justify-between ${isActive ? "font-medium" : ""}`}
                >
                  <span>{tab.label} ({count})</span>
                  {isActive && <Check />}
                </DropdownMenuItem>
              );
            })}
          </HoverDropdownMenu>
          <div className="w-px h-5 bg-border shrink-0" />
          <button
            type="button"
            onClick={() => setActiveStatusTab("ALL")}
            title="Bấm để xem tất cả đơn hàng"
            className="h-9 px-4 rounded-full bg-[#0071E3] text-white text-[15px] font-medium"
          >
            {activeStatusLabel}
          </button>
        </div>
      )}
      {/* MOBILE kieu Pancake: the tong tien cuon ngang — COD / Tra truoc /
          Cuoc VC, tinh tu don that dang loc. */}
      <div
        className="md:hidden shrink-0 flex gap-2.5 overflow-x-auto px-1 pb-0.5"
        style={{ scrollbarWidth: "none" }}
      >
        {(() => {
          const summary = ordersPageMeta.summary;
          const codTotal =
            summary?.codTotal ??
            filteredOrders.reduce((s, o) => s + (o.codAmount ?? o.totalAmount ?? 0), 0);
          const prepaidTotal =
            summary?.prepaidTotal ??
            filteredOrders.reduce(
              (s, o) => s + (o.paymentMethod === "BANK_TRANSFER" ? (o.totalAmount ?? 0) : 0),
              0
            );
          const shipTotal =
            summary?.shippingTotal ??
            summary?.shipTotal ??
            filteredOrders.reduce((s, o) => s + (o.shippingFee ?? 0), 0);
          const cards = [
            { icon: <Package className="w-5 h-5 text-[#14B8A6]" />, label: "COD", value: formatVND(codTotal) },
            { icon: <Coins className="w-5 h-5 text-[#3B82F6]" />, label: "Trả trước", value: formatVND(prepaidTotal) },
            { icon: <Truck className="w-5 h-5 text-[#F97316]" />, label: "Cước VC", value: formatVND(shipTotal) },
          ];
          return cards.map((c) => (
            <div
              key={c.label}
              className="shrink-0 w-[calc(50%-5px)] bg-card rounded-xl border border-border px-3.5 py-3"
            >
              <div className="flex items-center gap-1.5 text-[14px] text-muted-foreground">
                {c.icon}
                <span>{c.label}</span>
              </div>
              <div className="mt-1 text-[17px] font-semibold text-foreground tabular-nums truncate">
                {c.value}
              </div>
            </div>
          ));
        })()}
      </div>
      {/* 1. Tim kiem: o tim full-width (Input shadcn), icon kinh lup ben phai.
          Chi hien tren desktop; mobile dung o tim rieng o tren. */}
      <div className="relative shrink-0 hidden md:block">
        <Input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          aria-label="Tìm đơn hàng"
          placeholder="Tìm đơn hàng"
          className="h-9 pr-9 text-[13px]"
        />
        <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      </div>
      {/* 2. Hang cong cu: phan doan nguon ban (Tabs) ben trai, nut tac vu ben phai.
          Chi hien tren desktop; mobile dung header Pancake o tren. */}
      <div className="hidden md:flex items-center justify-between gap-2 flex-wrap shrink-0">
        <Tabs
          value={activeSource}
          onValueChange={(v) => setActiveSource(v as "ALL" | "POS" | "ONLINE")}
        >
          <TabsList className="h-9 p-0.5">
            <TabsTrigger value="ALL" className="h-8 px-3.5 text-[13px]">
              Tất cả
            </TabsTrigger>
            <TabsTrigger value="POS" className="h-8 px-3.5 text-[13px]">
              Bán tại quầy
            </TabsTrigger>
            <TabsTrigger value="ONLINE" className="h-8 px-3.5 text-[13px]">
              Online
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            onClick={handleToggleFilteredSelection}
            title={
              allFilteredSelected
                ? "Bỏ chọn tất cả đơn đang lọc"
                : "Chọn tất cả đơn đang lọc"
            }
          >
            Chọn đơn
          </Button>
          <HoverDropdownMenu
            trigger={
              <Button variant="outline">
                <span>Vận hành</span>
                <ChevronDown />
              </Button>
            }
            align="end"
            contentClassName="w-52"
          >
            <DropdownMenuItem
              className="cursor-pointer"
              onSelect={() => {
                if (selectedCount === 0) {
                  showToast("Vui lòng chọn ít nhất 1 đơn hàng");
                  return;
                }
                setPushResult(null);
                setIsCarrierModalOpen(true);
              }}
            >
              <Truck />
              <span>Đẩy ĐVVC</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer"
              onSelect={() => {
                if (selectedCount === 0) {
                  showToast("Vui lòng chọn ít nhất 1 đơn hàng");
                  return;
                }
                handlePrintOrders();
              }}
            >
              <Printer />
              <span>In hóa đơn 80mm</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer"
              onSelect={() => {
                if (selectedCount === 0) {
                  showToast("Vui lòng chọn ít nhất 1 đơn hàng");
                  return;
                }
                const confirmable = selectedOrders.filter((o) =>
                  ALLOWED_STATUS_TRANSITIONS[o.status]?.includes("CONFIRMED")
                );
                if (confirmable.length === 0) {
                  showToast("Các đơn đã chọn không xác nhận được ở trạng thái hiện tại");
                  return;
                }
                bulkUpdateOrdersStatus(
                  confirmable.map((o) => o.id),
                  "CONFIRMED"
                );
                showToast(`Đã xác nhận ${confirmable.length} đơn hàng`);
                setSelectedOrderIds([]);
              }}
            >
              <Zap className="text-amber-500 fill-amber-500" />
              <span>Cập nhật nhanh</span>
            </DropdownMenuItem>
          </HoverDropdownMenu>
          <Button variant="outline" onClick={handleExportExcel}>
            <Download />
            <span>Xuất</span>
          </Button>
          <Button onClick={openCreateOrderModal}>
            <Plus />
            <span>Tạo đơn</span>
          </Button>
        </div>
      </div>

      {/* 3. The trang noi dung (trang) kieu Poscake. Mobile: nen trong suot de
          cac the don doc nhu the rieng tren nen xam (kieu Pancake). */}
      <div className="flex-1 min-h-0 bg-card rounded-[18px] border border-border shadow-sm flex flex-col overflow-hidden max-md:bg-transparent max-md:rounded-none">
        {/* 3a. Tab phu kieu Poscake: Don hang / Can xu ly + icon tai lai, lich.
            Chi hien tren desktop. */}
        <div className="hidden md:flex items-center justify-between px-4 shrink-0 border-b border-border">
          <div className="flex items-center gap-5 text-[13px]">
            <button
              onClick={() => setActiveSubTab("ORDERS")}
              className={`h-10 flex items-center border-b-2 -mb-px ${
                activeSubTab === "ORDERS"
                  ? "text-primary border-primary"
                  : "text-muted-foreground border-transparent hover:text-foreground"
              }`}
            >
              Đơn hàng
            </button>
            <button
              onClick={() => setActiveSubTab("NEED_ACTION")}
              className={`h-10 flex items-center gap-1.5 border-b-2 -mb-px ${
                activeSubTab === "NEED_ACTION"
                  ? "text-primary border-primary"
                  : "text-muted-foreground border-transparent hover:text-foreground"
              }`}
            >
              Cần xử lý
              <Badge variant="secondary" className="px-1.5 py-px text-xs font-normal tabular-nums">
                {countsByStatus["NEW"] ?? 0}
              </Badge>
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="icon"
              onClick={refetchOrdersPage}
              title="Tải lại danh sách"
              className="h-8 w-8"
            >
              <RefreshCw />
            </Button>
            <HoverDropdownMenu
              trigger={
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground"
                >
                  <Calendar />
                  <span>{timeRangeLabel}</span>
                  <ChevronDown />
                </Button>
              }
              align="end"
              contentClassName="w-64"
            >
              {TIME_RANGE_OPTIONS.map((opt) => (
                <DropdownMenuItem
                  key={opt.key}
                  onSelect={() => setTimeRange(opt.key)}
                  className={`cursor-pointer justify-between ${
                    timeRange === opt.key ? "font-medium" : ""
                  }`}
                >
                  <span>{opt.label}</span>
                  {timeRange === opt.key && <Check />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <div className="px-2 pb-2 pt-1 space-y-2">
                <div className="px-1 text-[11px] font-medium text-muted-foreground">Tùy chọn khoảng ngày</div>
                <div className="flex items-center space-x-2 px-1">
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="h-8 min-w-0 flex-1 text-xs"
                  />
                  <span className="text-muted-foreground shrink-0">→</span>
                  <Input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="h-8 min-w-0 flex-1 text-xs"
                  />
                </div>
                <DropdownMenuItem
                  onSelect={() => {
                    if (startDate || endDate) setTimeRange("CUSTOM");
                  }}
                  className="cursor-pointer justify-center rounded-md bg-primary font-medium text-primary-foreground focus:bg-primary/90 focus:text-primary-foreground"
                >
                  Áp dụng
                </DropdownMenuItem>
              </div>
            </HoverDropdownMenu>
          </div>
        </div>
      {/* 3b. Hang pill trang thai: badge NHAT theo trang thai (nen soft +
          chu fg + vien fg/20). Tab dang chon: vien dam (border fg, khong /20) +
          font-semibold. Tab "Tat ca" dung badge trung tinh. Nhan va so dem
          CUNG co chu (13px). Hang cuon ngang; nut "∨" mo menu day du. */}
      <div className="hidden md:flex items-center gap-1.5 px-4 py-2.5 shrink-0">
        <div
          className="flex items-center gap-1.5 flex-1 min-w-0 overflow-x-auto"
          style={{ scrollbarWidth: "none" }}
        >
          {ALL_STATUS_TABS.map((tab) => {
            const isActive = activeStatusTab === tab.key;
            const count = countsByStatus[tab.key] ?? 0;
            const isAll = tab.key === "ALL";
            return (
              <button
                key={tab.key}
                id={`status-pill-${tab.key}`}
                onClick={() => setActiveStatusTab(tab.key)}
                className={cn(
                  "h-9 shrink-0 whitespace-nowrap rounded-full border px-3 text-[13px] flex items-center gap-1.5 transition-colors hover:opacity-80",
                  isAll
                    ? "border-border bg-background text-foreground"
                    : STATUS_TAB_STYLE[tab.key],
                  isActive && "font-semibold",
                  isActive && (isAll ? "border-foreground" : STATUS_TAB_ACTIVE_BORDER[tab.key])
                )}
              >
                <span>{tab.label}</span>
                <span className={cn("rounded px-1 py-px tabular-nums", isAll ? "bg-muted" : "bg-white/70")}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
        <HoverDropdownMenu
          trigger={
            <Button
              variant="outline"
              size="icon"
              title="Xem tất cả trạng thái"
              className="h-9 w-9 shrink-0"
            >
              <ChevronDown />
            </Button>
          }
          align="end"
          contentClassName="w-56"
        >
          {ALL_STATUS_TABS.map((tab) => {
            const count = countsByStatus[tab.key] ?? 0;
            const isActive = activeStatusTab === tab.key;
            return (
              <DropdownMenuItem
                key={tab.key}
                onSelect={() => setActiveStatusTab(tab.key)}
                className={`cursor-pointer justify-between ${isActive ? "font-medium" : ""}`}
              >
                <span>{tab.label}</span>
                <span className="flex items-center gap-1.5">
                  <Badge
                    variant="secondary"
                    className="px-1.5 py-px text-[13px] font-normal tabular-nums"
                  >
                    {count}
                  </Badge>
                  {isActive && <Check />}
                </span>
              </DropdownMenuItem>
            );
          })}
        </HoverDropdownMenu>
      </div>
      {/* 4. Bang danh sach: 10 cot du lieu (checkbox | ID | VC | Khach hang |
          SDT | San pham | Dia chi | Hanh trinh | Thoi gian | The/Ghi chu |
          Trang thai). Chi hien tren desktop (md+); mobile dung danh sach the
          ben duoi. */}
      <div className="flex-1 overflow-auto hidden md:block">
        <table className="w-full min-w-[1322px] border-collapse text-[13px] text-left table-fixed">
          {/* Do rong cot (sua theo phan hoi 06/12 ~23:11): SDT 190px du cho
              so + huy hieu "Vietnamobile"; San pham 140px; Dia chi co dinh
              120px (khoang 1 nua truoc day); Hanh trinh 138px; Trang thai
              176px chua pill 152px co dinh. Tong co dinh 1322px. min-w
              giu cot khong bi nen khi khung hep, tranh pill bi cat. */}
          <colgroup>
            <col className="w-9" />
            <col className="w-[92px]" />
            <col className="w-[64px]" />
            <col className="w-[168px]" />
            <col className="w-[190px]" />
            <col className="w-[140px]" />
            <col className="w-[120px]" />
            <col className="w-[138px]" />
            <col className="w-[88px]" />
            <col className="w-[110px]" />
            <col className="w-[176px]" />
          </colgroup>
          <TableHeader className="bg-muted sticky top-0 z-10 whitespace-nowrap">
            {selectedCount > 0 ? (
              <TableRow className="border-b bg-sky-50 hover:bg-sky-50">
                <TableHead className="h-10 w-9 px-3 py-0 text-center text-xs font-medium text-muted-foreground">
                  <Checkbox
                    checked={allFilteredSelected ? true : "indeterminate"}
                    onCheckedChange={() => handleSelectAll(false)}
                    aria-label="Bỏ chọn tất cả đơn hàng"
                    title="Bỏ chọn tất cả"
                  />
                </TableHead>
                <TableHead colSpan={10} className="h-10 px-2 py-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      aria-live="polite"
                      className="mr-1 whitespace-nowrap text-[13px] font-medium text-foreground tabular-nums"
                    >
                      Đã chọn {selectedCount} đơn
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setPushResult(null);
                        setIsCarrierModalOpen(true);
                      }}
                      className="text-xs"
                    >
                      <Truck />
                      <span>Đẩy đơn</span>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handlePrintLabelForSelected}
                      className="text-xs"
                    >
                      <Printer />
                      <span>In đơn</span>
                    </Button>
                  </div>
                </TableHead>
              </TableRow>
            ) : (
            <TableRow className="border-b hover:bg-muted">
              <TableHead className="h-10 w-9 px-3 py-0 text-center text-xs font-medium text-muted-foreground">
                <Checkbox
                  checked={false}
                  onCheckedChange={(v) => handleSelectAll(v === true)}
                  aria-label="Chọn tất cả đơn hàng đang hiển thị"
                  title="Chọn tất cả"
                />
              </TableHead>
              <TableHead className="h-10 w-[92px] px-3 py-0 text-xs font-medium text-muted-foreground">ID</TableHead>
              <TableHead className="h-10 w-[64px] px-1 py-0 text-xs font-medium text-muted-foreground">VC</TableHead>
              <TableHead className="h-10 w-[168px] px-3 py-0 text-xs font-medium text-muted-foreground">Khách hàng</TableHead>
              <TableHead className="h-10 w-[190px] px-2 py-0 text-xs font-medium text-muted-foreground">SĐT</TableHead>
              <TableHead className="h-10 w-[140px] px-2 py-0 text-xs font-medium text-muted-foreground">Sản phẩm</TableHead>
              <TableHead className="h-10 w-[120px] px-2 py-0 text-xs font-medium text-muted-foreground">Địa chỉ</TableHead>
              <TableHead className="h-10 w-[138px] px-2 py-0 text-xs font-medium text-muted-foreground">Hành trình</TableHead>
              <TableHead className="h-10 w-[88px] px-2 py-0 text-xs font-medium text-muted-foreground">Thời gian</TableHead>
              <TableHead className="h-10 w-[110px] px-2 py-0 text-xs font-medium text-muted-foreground">Thẻ/Ghi chú</TableHead>
              <TableHead className="h-10 w-[176px] px-2 py-0 text-xs font-medium text-muted-foreground">Trạng thái</TableHead>
            </TableRow>
            )}
          </TableHeader>

          <TableBody className="divide-y divide-border text-foreground">
            {filteredOrders.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={11} className="py-12 text-center text-muted-foreground">
                  Không tìm thấy đơn hàng nào phù hợp bộ lọc
                </TableCell>
              </TableRow>
            ) : (
              filteredOrders.map((o) => {
                const isSelected = selectedOrderIdSet.has(o.id);
                const code = o.code || o.orderCode || o.id.replace(/^order_/, "");
                const noteParts = [o.internalNote, o.printNote].map((n) => (n || "").trim()).filter(Boolean);
                const noteText = noteParts.join(" · ");
                const orderItems = o.items || [];
                const firstItem = orderItems[0];
                const journeyStep = JOURNEY_STEP[o.status] ?? 0;
                const journeyTracking = (o.carrierTrackingCode || "").trim();
                const journeyLine1 = journeyTracking || "";
                const journeyStageLabel =
                  journeyStep > 0 ? JOURNEY_STAGES[journeyStep - 1] : "Đã hủy";
                // Mốc SPX mới nhất (đã tra cứu): mô tả + giờ; tooltip liệt kê đủ các mốc.
                const journeyInfo = journeyByOrder[o.id];
                const journeyLatest =
                  journeyInfo && journeyInfo.events.length > 0 ? journeyInfo.latest : null;
                const orderUpdatedAtMs = o.updatedAt ? Date.parse(o.updatedAt) : NaN;
                const journeyErrorIsStale =
                  !!journeyInfo?.error &&
                  !!o.spxStatusText &&
                  Number.isFinite(orderUpdatedAtMs) &&
                  orderUpdatedAtMs > journeyInfo.fetchedAt;
                const journeyError = journeyErrorIsStale ? undefined : journeyInfo?.error;
                const journeyTooltip = journeyLatest
                  ? [`Mã vận đơn: ${journeyTracking}`, ...journeyInfo.events.map((e) => `${formatJourneyTime(e.time)} — ${e.desc}`)].join("\n")
                  : journeyLine1
                    ? `${journeyLine1} — ${journeyStageLabel}${o.spxStatusText ? ` — ${o.spxStatusText}` : ""}${journeyError ? ` — Lỗi tra cứu: ${shortJourneyError(journeyError)}` : ""}`
                    : `Chưa đẩy ĐVVC — ${journeyStageLabel}`;
                const journeyRefreshBtn = journeyTracking ? (
                  <button
                    type="button"
                    className="inline-flex shrink-0 items-center justify-center rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="Cập nhật lại hành trình từ SPX"
                    onClick={(e) => {
                      e.stopPropagation();
                      fetchOrderJourney(o);
                    }}
                  >
                    <RefreshCw className={cn("h-3 w-3", journeyLoadingIds[o.id] && "animate-spin")} />
                  </button>
                ) : null;
                // Nut copy ma van don: chi hien khi don co ma that; bam thi
                // copy ma (stopPropagation de khong mo modal / chon dong).
                const journeyCopyBtn = journeyTracking ? (
                  <button
                    type="button"
                    className="inline-flex shrink-0 items-center justify-center rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="Sao chép mã vận đơn"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCopyTrackingCode(o.id, journeyTracking);
                    }}
                  >
                    {copiedTrackingId === o.id ? (
                      <Check className="h-3 w-3 text-green-600" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                ) : null;

                return (
                  <TableRow
                    key={o.id}
                    className={
                      isSelected ? "h-[52px] bg-sky-100 hover:bg-sky-100/80" : "h-[52px] hover:bg-muted/50"
                    }
                  >
                    {/* Checkbox */}
                    <TableCell className="px-3 py-0 text-center">
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => toggleSelectOrder(o.id)}
                      />
                    </TableCell>

                    {/* ID: icon kenh (14px) + ma, bam de sao chep (nhu Poscake);
                        bam ten khach moi mo chi tiet */}
                    <TableCell className="px-3 py-0">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <OrderChannelIcon channelId={o.channelId} channelName={o.channelName} creationSource={o.creationSource} tags={o.tags} />
                        <span
                          onClick={() => handleCopyCode(code)}
                          className="font-medium text-primary hover:text-primary/80 cursor-pointer"
                          title="Bấm để sao chép mã đơn"
                        >
                          {code}
                        </span>
                      </div>
                    </TableCell>

                    {/* VC: chi chu ma hang ngan + dau tick (khong logo).
                        Ghi chu DVVC gop vao tooltip. */}
                    <TableCell className="px-1 py-0">
                      {hasCarrierWaybill(o) ? (
                        <span
                          className="inline-flex items-center gap-1 whitespace-nowrap select-none rounded-md bg-muted px-1.5 py-0.5"
                          title={
                            o.carrierNote
                              ? `Ghi chú ĐVVC: ${o.carrierNote.replace(/\s*\[SPX đồng kiểm: (BẬT|TẮT)[^\]]*\]/, "").trim() || o.carrierProvider}`
                              : o.carrierProvider
                          }
                        >
                          <span className="font-medium text-foreground">
                            {CARRIER_SHORT_LABEL[o.carrierProvider || ""] || o.carrierProvider}
                          </span>
                          <span className="font-medium text-muted-foreground">✓</span>
                        </span>
                      ) : null}
                    </TableCell>

                    {/* Khach hang: avatar + ten; bam ten mo chi tiet. Ghi chu noi bo
                        gop vao tooltip cua ten khach. */}
                    <TableCell className="px-3 py-0">
                      <div
                        onClick={() => setSelectedOrderToEdit(o)}
                        className="flex items-center gap-2 cursor-pointer group/cust hover:opacity-95"
                        title={o.internalNote ? `Ghi chú: ${o.internalNote}` : undefined}
                      >
                        <CustomerAvatar
                          name={o.customerName}
                          avatar={o.customerAvatar || customers[o.customerId]?.avatar || ""}
                          customerId={o.customerId}
                          sizeClassName="w-7 h-7"
                          showBadge={false}
                          clickable={false}
                        />
                        <span className="font-medium text-foreground group-hover/cust:text-muted-foreground truncate max-w-[94px]">
                          {o.customerName}
                        </span>
                      </div>
                    </TableCell>

                    {/* SDT + huy hieu nha mang mau theo nha mang; bam SDT thi
                        sao chep so (nhu bam ma don / ma van don). */}
                    <TableCell className="overflow-hidden px-2 py-0">
                      <div className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap">
                        {o.customerPhone ? (
                          <button
                            type="button"
                            title="Bấm để sao chép số điện thoại"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopyPhone(o.id, o.customerPhone);
                            }}
                            className="flex shrink-0 items-center gap-1 font-medium text-primary tabular-nums cursor-pointer hover:underline"
                          >
                            {copiedPhoneId === o.id ? (
                              <Check className="h-3.5 w-3.5 text-green-600" />
                            ) : null}
                            {o.customerPhone}
                          </button>
                        ) : (
                          <span className="font-medium text-primary tabular-nums">-</span>
                        )}
                        {o.customerPhone && renderSimCarrierBadge(o.customerPhone)}
                      </div>
                    </TableCell>

                    {/* San pham: ten san pham dau + so luong, con lai gom "+n",
                        di chuot xem du danh sach. Dung flex (khong wrap) thay cho
                        'block truncate' co span long: globals.css dat text-wrap:
                        pretty cho moi span, lam khoang trang truoc '+n' thanh diem
                        ngat dong -> o cao 2 dong, dong cao 53px. Flex thi '+n' la
                        muc rieng, khong con diem ngat; ten SP van truncate. */}
                    <TableCell className="overflow-hidden px-2 py-0">
                      {orderItems.length > 0 && firstItem ? (
                        <div className="min-w-0">
                          <span
                            className="flex items-center gap-1 truncate"
                          title={orderItems.map((it) => `${it.productName} ×${it.quantity}`).join(", ")}
                        >
                          <span className="min-w-0 truncate">
                            {firstItem.productName} ×{firstItem.quantity}
                          </span>
                          {orderItems.length > 1 && (
                            <span className="shrink-0 text-muted-foreground">
                              +{orderItems.length - 1}
                            </span>
                          )}
                          </span>
                          <span className="block truncate text-[11px] text-muted-foreground tabular-nums">
                            {formatVND(o.codAmount ?? o.totalAmount ?? 0)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>

                    {/* Dia chi: cat ngan 1 dong + tooltip toan van */}
                    <TableCell className="overflow-hidden px-2 py-0 text-muted-foreground">
                      <span
                        className="block truncate"
                        title={o.customerAddress || o.fullAddress || ""}
                      >
                        {o.customerAddress || o.fullAddress || "-"}
                      </span>
                    </TableCell>

                    {/* Hanh trinh: moc SPX moi nhat (mo ta + gio) neu tra duoc;
                        chua co ma van don thi "Chưa đẩy ĐVVC". Di chuot xem
                        du cac moc; nut xoay tai lai hanh trinh tu SPX. Tra loi
                        thi hien loi do chu (vd het han cookie) thay vi lang le
                        giu du lieu cu — vu cookie SPX het han 05/12. */}
                    <TableCell className="px-2 py-0">
                      <div className="min-w-0" title={journeyTooltip}>
                        {journeyLatest ? (
                          <>
                            <span className="block truncate text-xs font-medium text-foreground">
                              {journeyLatest.desc}
                            </span>
                            <span className="flex items-center gap-1 text-[11px] leading-4 text-muted-foreground tabular-nums">
                              <span className="truncate">{formatJourneyTime(journeyLatest.time)}</span>
                              {journeyRefreshBtn}
                              {journeyCopyBtn}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="block truncate text-xs">
                              {journeyLine1 ? (
                                <span className="font-medium text-foreground tabular-nums">{journeyLine1}</span>
                              ) : (
                                <span className="text-muted-foreground">Chưa đẩy ĐVVC</span>
                              )}
                            </span>
                            {journeyError || o.spxStatusText || journeyRefreshBtn ? (
                              <span className="flex items-center gap-1 text-[11px] leading-4 text-muted-foreground">
                                {journeyError ? (
                                  <span className="truncate text-red-600" title={shortJourneyError(journeyError)}>
                                    {shortJourneyError(journeyError)}
                                  </span>
                                ) : o.spxStatusText ? (
                                  <span className="truncate">{o.spxStatusText}</span>
                                ) : null}
                                {journeyRefreshBtn}
                                {journeyCopyBtn}
                              </span>
                            ) : null}
                          </>
                        )}
                      </div>
                    </TableCell>

                    {/* Thời gian: giờ + ngày tạo đơn */}
                    <TableCell className="px-2 py-0">
                      <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                        {orderDateTimeStr(o)}
                      </span>
                    </TableCell>
                    {/* The/Ghi chú: thẻ đầu tiên + icon ghi chú gộp trong một ô */}
                    <TableCell className="px-2 py-0">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        {o.tags && o.tags.length > 0 ? (
                        <span
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-muted text-xs text-muted-foreground whitespace-nowrap max-w-[72px] min-w-0 overflow-hidden"
                          title={o.tags.join(", ")}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-status-received shrink-0" />
                          <span className="truncate min-w-0">{o.tags[0]}</span>
                          {o.tags.length > 1 && (
                            <span className="text-muted-foreground shrink-0">+{o.tags.length - 1}</span>
                          )}
                        </span>
                      ) : null}
                        {noteText ? (
                        <span
                          title={noteText}
                          className="min-w-0 flex-1 cursor-pointer text-xs leading-4 text-foreground line-clamp-2 break-words"
                          onClick={() => setSelectedOrderToEdit(o)}
                        >
                          {noteText}
                        </span>
                      ) : null}
                      </div>
                    </TableCell>
                    {/* Trang thai: pill NHAT (Badge variant trang thai moi) — giu
                        hinh dang cu (cao 24px, bo rounded-md) nhung RONG CO DINH
                        152px, chu can giua, khong cat chu. font-sans bat buoc:
                        CSS global ep td dung JetBrains Mono, lam nhan dai
                        "Cho chuyen hang" tran khoi pill 140px (sua 07/12).
                        Hover mo menu, bam de ghim
                        (HoverDropdownMenu): chuyen trang thai + Huy don + Xoa
                        don + Tao trung lap. Don da huy chi con Xoa don +
                        Tao trung lap. */}
                    <TableCell className="overflow-hidden px-2 py-0">
                      <HoverDropdownMenu
                        trigger={
                          <button
                            type="button"
                            className={cn(
                              badgeVariants({
                                variant: STATUS_BADGE_VARIANT[o.status] || "statusReceived",
                              }),
                              "h-6 inline-flex w-[152px] shrink-0 cursor-pointer justify-center gap-1 rounded-md px-2 font-sans text-[13px] font-normal"
                            )}
                          >
                            <span className="whitespace-nowrap">
                              {ORDER_STATUS_LABELS[o.status] || o.status}
                            </span>
                            <ChevronDown className="h-3 w-3 shrink-0" />
                          </button>
                        }
                        triggerClassName="w-[152px] shrink-0"
                        align="end"
                        contentClassName="w-52"
                      >
                        {o.status !== "CANCELLED" && (
                          <>
                            {ORDER_STATUS_ORDER.filter((key) => ALLOWED_STATUS_TRANSITIONS[o.status]?.includes(key)).map((key) => (
                              <DropdownMenuItem
                                key={key}
                                onSelect={() => updateOrderStatus(o.id, key)}
                                className={`cursor-pointer justify-between ${
                                  o.status === key ? "font-medium" : ""
                                }`}
                              >
                                <span>{ORDER_STATUS_LABELS[key]}</span>
                                {o.status === key && <Check />}
                              </DropdownMenuItem>
                            ))}
                            <DropdownMenuSeparator />
                          </>
                        )}
                        {o.status !== "CANCELLED" && canCancelOrder(o.status) && (
                          <DropdownMenuItem
                            onSelect={() => setOrderToCancel(o)}
                            className="cursor-pointer text-destructive focus:bg-destructive/10 focus:text-destructive"
                          >
                            <XCircle />
                            <span>Hủy đơn</span>
                          </DropdownMenuItem>
                        )}
                        {canDeleteOrder(o) && (
                        <DropdownMenuItem
                          onSelect={() => setOrderToDelete(o)}
                          className="cursor-pointer text-destructive focus:bg-destructive/10 focus:text-destructive"
                        >
                          <Trash2 />
                          <span>Xóa đơn</span>
                        </DropdownMenuItem>
                        )}
                        {o.status !== "CANCELLED" &&
                          o.status !== "RETURNED" &&
                          (o.carrierTrackingCode || "")
                            .trim()
                            .toUpperCase()
                            .startsWith("SPX") && (
                            <DropdownMenuItem
                              onSelect={() => setLabelPrintOrders([o])}
                              className="cursor-pointer"
                            >
                              <Printer />
                              <span>In nhãn vận đơn SPX</span>
                            </DropdownMenuItem>
                          )}
                        <DropdownMenuItem
                          onSelect={() => handlePrintReceiptForOrder(o)}
                          className="cursor-pointer"
                        >
                          <Printer />
                          <span>In hóa đơn 80mm</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => setOrderToDuplicate(o)}
                          className="cursor-pointer"
                        >
                          <Copy />
                          <span>Tạo trùng lặp</span>
                        </DropdownMenuItem>
                      </HoverDropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </table>
      </div>
      {/* 4a. Danh sach the cho dien thoai kieu Pancake (chi hien duoi md).
          Moi don la 1 the: logo + ma + gio, pill trang thai, khach + SDT,
          tom tat san pham + tong tien, kho + DVVC, 2 nut In don / Trang thai.
          Bam vao the thi mo chi tiet don. */}
      <div className="flex-1 overflow-y-auto md:hidden px-1 py-2 space-y-2.5">
        {filteredOrders.length === 0 ? (
          <div className="py-12 text-center text-muted-foreground text-sm">
            Không tìm thấy đơn hàng nào phù hợp bộ lọc
          </div>
        ) : (
          filteredOrders.map((o) => {
            const code = o.code || o.orderCode || o.id.replace(/^order_/, "");
            const totalAmount = o.codAmount ?? o.totalAmount ?? 0;
            const logo = shopLogoFor(o);
            return (
              <div
                key={o.id}
                className="bg-card rounded-xl border border-border shadow-sm p-3.5 space-y-2.5"
              >
                {/* Hang 1: logo shop + ma don + gio (bam mo chi tiet) */}
                <div
                  onClick={() => setSelectedOrderToEdit(o)}
                  className="flex items-center gap-2.5 cursor-pointer min-w-0"
                >
                  {logo ? (
                    <img
                      src={logo}
                      alt=""
                      className="w-10 h-10 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center shrink-0">
                      <Store className="w-5 h-5 text-muted-foreground" />
                    </div>
                  )}
                  <span className="text-[17px] font-semibold text-foreground truncate">
                    {code}
                  </span>
                  {isLandiOrder(o) && (
                    <span
                      className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-[#F97316] text-[10px] font-bold leading-none text-white"
                      title="Đơn từ Landi giavikinhmon"
                      aria-label="Đơn từ Landi giavikinhmon"
                    >
                      L
                    </span>
                  )}
                  <span className="ml-auto text-[13px] text-muted-foreground tabular-nums shrink-0">
                    {orderTimeStr(o)}
                  </span>
                </div>
                {/* Hang 2: pill trang thai DAM (bam de doi trang thai) */}
                <div>
                  <HoverDropdownMenu
                    trigger={
                      <button
                        type="button"
                        style={{ backgroundColor: STATUS_PILL_SOLID[o.status] || "#8C8C8C" }}
                        className="h-8 w-[152px] shrink-0 justify-center rounded-md px-2 font-sans text-[13px] font-medium text-white flex items-center gap-1"
                      >
                        <span>{ORDER_STATUS_LABELS[o.status] || o.status}</span>
                        <ChevronDown className="h-3.5 w-3.5" />
                      </button>
                    }
                    align="start"
                    contentClassName="w-52"
                  >
                    {statusMenuItems(o)}
                  </HoverDropdownMenu>
                </div>
                {/* Hang 3: khach + SDT xanh (bam SDT goi that) */}
                <div className="flex items-center gap-2 min-w-0">
                  <User className="w-4 h-4 text-muted-foreground shrink-0" />
                  <span className="text-[15px] text-foreground truncate flex-1 min-w-0">
                    {o.customerName}
                  </span>
                  {o.customerPhone ? (
                    <a
                      href={`tel:${o.customerPhone}`}
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-1 text-[#2563EB] font-medium text-[15px] shrink-0"
                    >
                      <Phone className="w-4 h-4" />
                      {o.customerPhone}
                    </a>
                  ) : (
                    <span className="text-sm text-muted-foreground shrink-0">—</span>
                  )}
                </div>
                {/* Hang 4: tom tat san pham + tong tien (bam mo chi tiet) */}
                <div
                  onClick={() => setSelectedOrderToEdit(o)}
                  className="flex items-center gap-2 cursor-pointer min-w-0"
                >
                  <ShoppingBag className="w-4 h-4 text-muted-foreground shrink-0" />
                  <span className="text-[15px] text-foreground truncate flex-1 min-w-0">
                    {productSummaryText(o)}
                  </span>
                  <span className="text-[15px] font-semibold text-foreground tabular-nums shrink-0">
                    {formatVND(totalAmount)}
                  </span>
                </div>
                {/* Hang 5: kho + don vi van chuyen */}
                <div className="flex items-center gap-2 min-w-0">
                  <Warehouse className="w-4 h-4 text-muted-foreground shrink-0" />
                  <span className="text-[15px] text-foreground truncate flex-1 min-w-0">
                    {o.warehouseName || "—"}
                  </span>
                  <span className="text-[15px] text-muted-foreground truncate shrink-0">
                    {carrierLabelFor(o)}
                  </span>
                </div>
                {/* The (neu co) */}
                {o.tags && o.tags.length > 0 && (
                  <div className="flex gap-1.5 flex-wrap">
                    {o.tags.map((t) => (
                      <span
                        key={t}
                        className="text-xs px-2 py-0.5 rounded-md bg-muted text-muted-foreground"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}
                {/* Ghi chu anh dien: hien thang noi dung, khong icon;
                    khong ghi chu thi khong hien dong nay. */}
                {(() => {
                  const mobileNote = [o.internalNote, o.printNote]
                    .map((n) => (n || "").trim())
                    .filter(Boolean)
                    .join(" · ");
                  return mobileNote ? (
                    <div
                      onClick={() => setSelectedOrderToEdit(o)}
                      className="cursor-pointer text-[14px] leading-5 text-foreground break-words"
                    >
                      {mobileNote}
                    </div>
                  ) : null;
                })()}
                {/* Duong ke + 2 nut: In don hang | Trang thai */}
                <div className="flex items-center border-t border-border pt-2">
                  <button
                    type="button"
                    onClick={() => handlePrintReceiptForOrder(o)}
                    className="flex-1 flex items-center justify-center gap-2 h-10 text-[15px] text-foreground"
                  >
                    <Printer className="w-4 h-4" />
                    In đơn hàng
                  </button>
                  <div className="w-px h-6 bg-border shrink-0" />
                  <HoverDropdownMenu
                    trigger={
                      <button
                        type="button"
                        className="flex-1 flex items-center justify-center gap-2 h-10 text-[15px] text-foreground"
                      >
                        <Pencil className="w-4 h-4" />
                        Trạng thái
                      </button>
                    }
                    triggerClassName="flex-1"
                    align="end"
                    contentClassName="w-52"
                  >
                    {statusMenuItems(o)}
                  </HoverDropdownMenu>
                </div>
              </div>
            );
          })
        )}
      </div>
      {selectedCount > 0 && (
        <div className="flex shrink-0 items-center gap-2 border-t border-border bg-sky-50 px-3 py-2 md:hidden">
          <Checkbox
            checked={allFilteredSelected ? true : "indeterminate"}
            onCheckedChange={() => handleSelectAll(false)}
            aria-label="Bỏ chọn tất cả đơn hàng"
            title="Bỏ chọn tất cả"
          />
          <span
            aria-live="polite"
            className="whitespace-nowrap text-[13px] font-medium text-foreground tabular-nums"
          >
            Đã chọn {selectedCount} đơn
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setPushResult(null);
                setIsCarrierModalOpen(true);
              }}
              className="text-xs"
            >
              <Truck />
              <span>Đẩy đơn</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handlePrintLabelForSelected}
              className="text-xs"
            >
              <Printer />
              <span>In đơn</span>
            </Button>
          </div>
        </div>
      )}
      {/* 4b. Thanh tong ket kieu Poscake: COD + Cuoc VC cua don dang chon (neu co)
          hoac don dang loc. Poscake con co "Tra truoc" va "Phi VC thu khach" —
          du lieu OmniCRM khong co 2 so nay nen chi hien 2 so co that. */}
      {(() => {
        const summaryOrders =
          selectedCount > 0 ? selectedOrders : filteredOrders;
        const serverSummary = selectedCount > 0 ? null : ordersPageMeta.summary;
        const codTotal =
          serverSummary?.codTotal ??
          summaryOrders.reduce((s, o) => s + (o.codAmount ?? o.totalAmount ?? 0), 0);
        const shipTotal =
          serverSummary?.shippingTotal ??
          serverSummary?.shipTotal ??
          summaryOrders.reduce((s, o) => s + (o.shippingFee ?? 0), 0);
        return (
          <div className="bg-card border-t border-border px-3 md:px-4 py-2.5 hidden md:flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-muted-foreground shrink-0 tabular-nums">
            <span>
              COD: <strong className="text-foreground">{formatVND(codTotal)}</strong>
            </span>
            <span>
              Cước VC: <strong className="text-foreground">{formatVND(shipTotal)}</strong>
            </span>
            <span className="text-muted-foreground">
              {selectedCount > 0
                ? `(${selectedCount} đơn đã chọn)`
                : `(${ordersPageMeta.total} đơn đang lọc)`}
            </span>
          </div>
        );
      })()}
      {/* Phan trang server: giu don da chon khi chuyen trang */}
      <div className="bg-card border-t border-border px-3 md:px-4 py-2 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground shrink-0">
        <span aria-live="polite">
          {ordersPageMeta.isLoading
            ? "Đang tải đơn…"
            : ordersPageMeta.error
              ? `Lỗi tải đơn: ${ordersPageMeta.error}`
              : `Trang ${ordersPageMeta.page}/${Math.max(1, Math.ceil(ordersPageMeta.total / ordersPageMeta.pageSize))} · ${ordersPageMeta.total} đơn${selectedCount > 0 ? ` · đã chọn ${selectedCount}` : ""}`}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <label className="flex items-center gap-1">
            <span className="hidden sm:inline">Mỗi trang</span>
            <select
              aria-label="Số đơn mỗi trang"
              value={ordersPageSize}
              onChange={(e) => setOrdersPageSize(Number(e.target.value))}
              className="h-8 rounded-md border border-border bg-card px-1.5 text-[13px]"
            >
              {[20, 50, 100].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            aria-label="Trang trước"
            disabled={ordersPage <= 1 || ordersPageMeta.isLoading}
            onClick={() => setOrdersPage((p) => Math.max(1, p - 1))}
            className="h-8 w-8 flex items-center justify-center rounded-md border border-border disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Trang sau"
            disabled={
              ordersPageMeta.isLoading ||
              ordersPage >= Math.ceil(ordersPageMeta.total / ordersPageMeta.pageSize)
            }
            onClick={() => setOrdersPage((p) => p + 1)}
            className="h-8 w-8 flex items-center justify-center rounded-md border border-border disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
      </div>
      {/* 5. Dialog: Gửi đơn hàng sang Đơn vị vận chuyển (ĐVVC) */}
      {isCarrierModalOpen && (
        <Dialog open={isCarrierModalOpen} onOpenChange={setIsCarrierModalOpen}>
          <DialogContent className="max-w-md gap-4 p-5">
            <DialogHeader className="flex-row items-start gap-2 space-y-0 border-b pb-3 text-left">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Truck className="h-4 w-4" />
              </div>
              <div>
                <DialogTitle className="text-sm font-medium">Gửi đơn hàng sang ĐVVC</DialogTitle>
                <DialogDescription className="text-xs">
                  Đang chọn <strong>{selectedCount}</strong> đơn hàng để gửi vận chuyển
                </DialogDescription>
              </div>
            </DialogHeader>

            <div className="space-y-3.5 text-xs">
              {/* Chọn ĐVVC */}
              <div>
                <Label className="mb-1 block text-xs">
                  Đơn vị vận chuyển <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={selectedCarrier}
                  onValueChange={(v) => setSelectedCarrier(v as CarrierProvider)}
                >
                  <SelectTrigger className="h-9 font-medium">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SPX">Shopee Xpress (SPX)</SelectItem>
                    <SelectItem value="GHN">Giao Hàng Nhanh (GHN)</SelectItem>
                    <SelectItem value="GHTK">Giao Hàng Tiết Kiệm (GHTK)</SelectItem>
                    <SelectItem value="VIETTEL_POST">Viettel Post</SelectItem>
                    <SelectItem value="JT_EXPRESS">J&T Express</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Kho lấy hàng */}
              <div>
                <Label className="mb-1 block text-xs">Kho xuất hàng</Label>
                {(() => {
                  const selectedWarehouses = Array.from(
                    new Map(
                      selectedOrders
                        .map((o: any) => {
                          const wh = warehouses.find((w) => w.id === o.warehouseId) || warehouses.find((w) => w.isDefault) || warehouses[0];
                          return wh ? [wh.id, wh] : null;
                        })
                        .filter(Boolean) as any
                    ).values()
                  ) as any[];
                  const shown = selectedWarehouses.length > 0 ? selectedWarehouses : [warehouses.find((w) => w.isDefault) || warehouses[0]].filter(Boolean);
                  return (
                    <div className="flex min-h-9 items-center rounded-md border border-input bg-muted/40 px-3 text-[13px] font-medium">
                      {shown.length === 0
                        ? "Chưa có kho hàng"
                        : shown.map((w: any) => `${w.name} — ${w.code}${w.isDefault ? " (Mặc định)" : ""}`).join(" · ")}
                    </div>
                  );
                })()}
              </div>

              {/* Ghi chú ĐVVC */}
              <div>
                <Label className="mb-1 block text-xs">Ghi chú cho ĐVVC</Label>
                <Input
                  type="text"
                  value={carrierNote}
                  onChange={(e) => setCarrierNote(e.target.value)}
                  placeholder="Ví dụ: Đơn vị vận chuyển lấy hàng..."
                  className="h-9"
                />
              </div>

              {/* Đồng kiểm SPX: mặc định bật, tắt được theo lần đẩy.
                  Thử hàng không áp dụng cho gia vị có seal nên không có
                  lựa chọn đó. Chỉ áp dụng khi tạo vận đơn SPX mới. */}
              <div className="p-3 bg-muted border border-border rounded-lg space-y-2">
                <p className="font-medium text-foreground">
                  Đồng kiểm SPX{selectedCarrier !== "SPX" ? " (chỉ áp dụng cho SPX)" : ""}
                </p>
                <label className="flex items-start space-x-2 cursor-pointer">
                  <input
                    type="radio"
                    name="spxMutualCheck"
                    checked={spxMutualCheck}
                    onChange={() => setSpxMutualCheck(true)}
                    disabled={selectedCarrier !== "SPX"}
                    className="mt-0.5 text-muted-foreground"
                  />
                  <span>
                    Cho khách xem hàng, không cho thử{" "}
                    <span className="text-muted-foreground">(mặc định)</span>
                  </span>
                </label>
                <label className="flex items-start space-x-2 cursor-pointer">
                  <input
                    type="radio"
                    name="spxMutualCheck"
                    checked={!spxMutualCheck}
                    onChange={() => setSpxMutualCheck(false)}
                    disabled={selectedCarrier !== "SPX"}
                    className="mt-0.5 text-muted-foreground"
                  />
                  <span>Tắt đồng kiểm — khách không xem hàng trước khi nhận</span>
                </label>
                <p className="text-muted-foreground">
                  Khách mở gói ngoài kiểm ngoại quan/số lượng, không mở seal
                  sản phẩm, không dùng/thử. Thử hàng không áp dụng cho bột
                  gia vị có seal. Phí đồng kiểm (nếu SPX tính) lấy đúng số
                  SPX trả về và hiện ở kết quả đẩy đơn — app không tự ước tính.
                </p>
              </div>

              {/* Giao một phần SPX: mặc định bật. Chỉ đơn nhiều sản phẩm;
                  khách nhận một phần, phần còn lại hoàn về, COD điều
                  chỉnh theo phần khách nhận. */}
              <div className="p-3 bg-muted border border-border rounded-lg space-y-2">
                <p className="font-medium text-foreground">
                  Giao một phần SPX{selectedCarrier !== "SPX" ? " (chỉ áp dụng cho SPX)" : ""}
                </p>
                <label className="flex items-start space-x-2 cursor-pointer">
                  <input
                    type="radio"
                    name="spxPartialDelivery"
                    checked={!spxPartialDelivery}
                    onChange={() => setSpxPartialDelivery(false)}
                    disabled={selectedCarrier !== "SPX"}
                    className="mt-0.5 text-muted-foreground"
                  />
                  <span>Không cho giao một phần</span>
                </label>
                <label className="flex items-start space-x-2 cursor-pointer">
                  <input
                    type="radio"
                    name="spxPartialDelivery"
                    checked={spxPartialDelivery}
                    onChange={() => setSpxPartialDelivery(true)}
                    disabled={selectedCarrier !== "SPX"}
                    className="mt-0.5 text-muted-foreground"
                  />
                  <span>
                    Cho giao một phần — khách nhận một phần, phần còn lại hoàn về{" "}
                    <span className="text-muted-foreground">(mặc định)</span>
                  </span>
                </label>
                <p className="text-muted-foreground">
                  Chỉ áp dụng đơn có nhiều hơn 1 sản phẩm; đơn 1 sản phẩm
                  app tự tắt dịch vụ và vẫn đẩy bình thường. Khách kiểm đếm, chọn
                  phần muốn nhận, không mở seal/dùng thử. Bưu tá gọi anh
                  xác nhận phần khách nhận, anh điều chỉnh COD trong vòng
                  5 phút sau cuộc gọi. Phí giao một phần (nếu SPX tính) lấy
                  đúng số SPX trả về.
                </p>
              </div>

              {/* Kiem tra du thong tin: chi don du SDT + dia chi + san pham moi day duoc.
                  Chi hien don thieu thong tin; don du dieu kien chi hien so luong. */}
              <div className="space-y-1.5">
                <Label className="block text-xs">
                  Kiểm tra thông tin ({pushableCount}/{selectedCount} đơn đủ điều kiện)
                </Label>
                {pushChecks.filter(({ check }) => !check.ok).length === 0 ? (
                  <p className="text-emerald-700 text-xs">
                    Tất cả đơn đã đủ SĐT, địa chỉ và sản phẩm.
                  </p>
                ) : (
                  pushChecks
                    .filter(({ check }) => !check.ok)
                    .map(({ order, check }) => (
                      <div
                        key={order.id}
                        className="flex items-start justify-between gap-2 p-2 bg-card border border-border rounded-lg"
                      >
                        <span className="font-medium text-foreground">
                          {order.code || order.orderCode || order.id}
                        </span>
                        <span className="text-destructive text-right">
                          Thiếu: {check.missingLabels.join(", ")}
                        </span>
                      </div>
                    ))
                )}
              </div>
            </div>

            <DialogFooter className="border-t border-border pt-3">
              <Button variant="outline" onClick={() => setIsCarrierModalOpen(false)}>
                Hủy bỏ
              </Button>
              <Button onClick={handleConfirmPushToCarrier} disabled={pushableCount === 0}>
                <Truck />
                <span>
                  {pushableCount === selectedCount
                    ? "Xác nhận gửi sang ĐVVC"
                    : `Chỉ gửi ${pushableCount} đơn đủ điều kiện`}
                </span>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Hop thong bao ket qua day don: so don thanh cong / that bai; chi don
          that bai moi hien loi chi tiet. Don thanh cong chi hien so luong. */}
      {isPushResultOpen && pushResult && (
        <Dialog open={isPushResultOpen} onOpenChange={handlePushResultOpenChange}>
          <DialogContent className="max-w-md gap-4 p-5">
            <DialogHeader className="border-b pb-3 text-left">
              <DialogTitle className="text-sm font-medium">
                Kết quả gửi đơn sang ĐVVC ({selectedCarrier})
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-2 text-sm">
              <p className="text-emerald-700">Thành công: {pushResult.pushed.length} đơn</p>
              {selectedCarrier === "SPX" &&
                pushResult.pushed
                  .filter((p) => typeof p.allowMutualCheck === "boolean")
                  .map((p) => (
                    <p key={p.orderId} className="text-xs text-muted-foreground">
                      Đơn {p.code}: Đồng kiểm SPX{" "}
                      {p.allowMutualCheck
                        ? "đã gửi yêu cầu BẬT — cho khách xem hàng, không cho thử"
                        : "đã gửi yêu cầu TẮT — khách không xem hàng trước khi nhận"}
                      {typeof p.mutualCheckFee === "number"
                        ? ` · phí đồng kiểm SPX trả về ${p.mutualCheckFee.toLocaleString("vi-VN")}đ`
                        : ""}
                      {p.verifyMismatch ? ` · ${p.verifyMismatch}` : ""}
                      .
                      {typeof p.allowPartialDelivery === "boolean"
                        ? ` Giao một phần SPX ${p.allowPartialDelivery ? "đã gửi yêu cầu BẬT — khách nhận một phần, phần còn lại hoàn về" : "TẮT"}${typeof p.partialDeliveryFee === "number" ? ` · phí giao một phần SPX trả về ${p.partialDeliveryFee.toLocaleString("vi-VN")}đ` : ""}${p.partialDeliveryNote ? ` · ${p.partialDeliveryNote}` : ""}.`
                        : ""}
                    </p>
                  ))}
              {pushResult.blocked.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-destructive">Thất bại: {pushResult.blocked.length} đơn</p>
                  {pushResult.blocked.map((b) => (
                    <div
                      key={b.orderId}
                      className="p-2 bg-card border border-destructive/20 rounded-lg text-xs"
                    >
                      <span className="font-medium text-foreground">{b.code}</span>
                      <span className="text-destructive">
                        {" "}— {b.uncertain ? "Chưa rõ kết quả" : b.category === "DATA" ? "Lỗi dữ liệu đơn" : b.category === "CONFIG" ? "Lỗi cấu hình" : b.category === "SPX" ? "SPX từ chối" : "Lỗi app/kết nối"}: {b.missingLabels.join(", ")}
                        {b.userAction ? ` ${b.userAction}` : ""}
                        {b.uncertain ? " Không bấm đẩy lại như lỗi thường." : ""}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground text-xs">Không có đơn nào thất bại.</p>
              )}
            </div>
            <DialogFooter className="border-t border-border pt-3">
              <Button
                variant={
                  pushResult.pushed.length > 0 && selectedCarrier === "SPX"
                    ? "outline"
                    : "default"
                }
                onClick={() => handlePushResultOpenChange(false)}
              >
                Đóng
              </Button>
              {pushResult.pushed.length > 0 && selectedCarrier === "SPX" && (
                <Button onClick={handlePrintPushedLabels}>
                  In nhãn {pushResult.pushed.length} đơn thành công
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Dialog xác nhận xóa đơn vĩnh viễn (từ menu trạng thái) */}
      {orderToDelete && (
        <Dialog open={!!orderToDelete} onOpenChange={() => setOrderToDelete(null)}>
          <DialogContent className="max-w-md gap-4 p-5">
            <DialogHeader className="text-left">
              <DialogTitle className="text-sm font-medium">Xóa đơn hàng vĩnh viễn?</DialogTitle>
              <DialogDescription>
                Đơn <span className="font-medium text-foreground">#{orderToDelete.code || (orderToDelete as any).orderCode || orderToDelete.id}</span>{" "}
                sẽ bị xóa khỏi hệ thống. Đơn đã xóa <span className="font-medium text-destructive">không khôi phục được</span> và
                không còn trong báo cáo.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="border-t border-border pt-3">
              <Button variant="outline" onClick={() => setOrderToDelete(null)} disabled={isDeleting}>
                Hủy bỏ
              </Button>
              <Button variant="destructive" onClick={handleConfirmDelete} disabled={isDeleting}>
                {isDeleting ? "Đang xóa..." : "Xóa đơn"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Dialog xác nhận tạo đơn trùng lặp — dung hop thoai Poscake (anh f3):
          icon "i" xanh tren dau, tieu de "Canh bao", 2 nut can phai. */}
      {orderToDuplicate && (
        <Dialog open={!!orderToDuplicate} onOpenChange={() => setOrderToDuplicate(null)}>
          <DialogContent className="max-w-[480px] gap-0 p-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
              <Info className="h-5 w-5 text-primary" />
            </div>
            <DialogHeader className="mt-3 text-left">
              <DialogTitle>Cảnh báo</DialogTitle>
              <DialogDescription>Bạn có thực sự muốn tạo đơn hàng mới trùng lặp?</DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-5">
              <Button variant="outline" onClick={() => setOrderToDuplicate(null)} disabled={isDuplicating}>
                Hủy
              </Button>
              <Button onClick={handleConfirmDuplicate} disabled={isDuplicating}>
                {isDuplicating ? "Đang tạo..." : "Đồng ý"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {/* Dialog Tao don moi (nut "Tao don" kieu Poscake) */}
      {isModalOpen && (
        <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <DialogContent className="flex max-h-[90vh] w-full max-w-2xl flex-col gap-0 overflow-hidden p-0 max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:max-w-[100vw] max-md:rounded-none">
            <DialogHeader className="shrink-0 flex-row items-center justify-between space-y-0 border-b px-5 py-4 text-left max-md:hidden">
              <DialogTitle className="text-[14px] font-semibold">Tạo đơn hàng</DialogTitle>
            </DialogHeader>
            {/* Mobile kieu Pancake: cac the San pham / Thanh toan / Ghi chu /
                Thong tin van chuyen + nut Luu full chieu rong. Dung dung state
                va handler cua dialog inline (khong them logic moi). */}
            <div className="md:hidden flex flex-col flex-1 min-h-0 bg-[#F5F5F7]">
              <div className="shrink-0 flex items-center gap-2 px-3 pt-3 pb-2 bg-background border-b border-border">
                <button
                  type="button"
                  aria-label="Quay lại"
                  onClick={() => setIsModalOpen(false)}
                  className="w-9 h-9 rounded-full border border-border bg-background flex items-center justify-center shrink-0"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <span className="flex-1 min-w-0 text-[17px] font-semibold truncate">Tạo đơn</span>
                <HoverDropdownMenu
                  trigger={
                    <button
                      type="button"
                      aria-label="Menu"
                      className="w-9 h-9 rounded-full border border-border bg-background flex items-center justify-center shrink-0"
                    >
                      <Menu className="w-5 h-5" />
                    </button>
                  }
                  align="end"
                  contentClassName="w-48"
                >
                  <DropdownMenuItem onSelect={() => setIsModalOpen(false)} className="cursor-pointer">
                    <X className="w-4 h-4" />
                    <span>Hủy tạo đơn</span>
                  </DropdownMenuItem>
                </HoverDropdownMenu>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-2">
                <div className="bg-card rounded-2xl border border-border p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-semibold">Sản phẩm</span>
                    <button
                      type="button"
                      onClick={() => setCreateMobilePickerOpen((v) => !v)}
                      className="text-[13px] text-primary flex items-center gap-0.5"
                    >
                      {createMobilePickerOpen ? "Đóng" : "Chỉnh sửa"}
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <Store className="w-5 h-5 text-muted-foreground shrink-0" />
                    <span className="text-[13px] truncate">
                      {(channels || []).find((c: any) => c.id === createChannelId)?.name || "—"}
                    </span>
                    <span className="ml-auto text-[13px] text-muted-foreground shrink-0">
                      Số mẫu mã: {createItems.length}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <Warehouse className="w-5 h-5 text-muted-foreground shrink-0" />
                    <span className="text-[13px] truncate">
                      {(() => { const w = (warehouses || []).find((x: any) => x.id === createWarehouseId); return w ? `${w.name} — ${w.code}${w.isDefault ? " (Mặc định)" : ""}` : "—"; })()}
                    </span>
                    <span className="ml-auto text-[13px] text-muted-foreground shrink-0">
                      Số lượng SP: {createItems.reduce((sum, it) => sum + (it.quantity || 0), 0)}
                    </span>
                  </div>
                  {createItems.length > 0 && (
                    <div className="mt-3 divide-y divide-border border-t border-border">
                      {createItems.map((it, idx) => (
                        <div key={it.id || idx} className="py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="flex-1 min-w-0">
                              <span className="block truncate text-[13px]">{it.productName}</span>
                              <span className="block text-xs text-muted-foreground">{it.sku}</span>
                            </span>
                            <span className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label="Giảm số lượng"
                                onClick={() => handleCreateUpdateItemQty(idx, it.quantity - 1)}
                                className="w-7 h-7 rounded-full border border-border flex items-center justify-center text-[15px]"
                              >
                                −
                              </button>
                              <span className="w-6 text-center text-[13px] tabular-nums">{it.quantity}</span>
                              <button
                                type="button"
                                aria-label="Tăng số lượng"
                                onClick={() => handleCreateUpdateItemQty(idx, it.quantity + 1)}
                                className="w-7 h-7 rounded-full border border-border flex items-center justify-center text-[15px]"
                              >
                                +
                              </button>
                            </span>
                            <span className="w-[72px] text-right text-[13px] font-medium tabular-nums shrink-0">
                              {formatVND(it.totalPrice)}
                            </span>
                            <button
                              type="button"
                              aria-label="Xóa sản phẩm"
                              onClick={() => handleCreateRemoveItem(idx)}
                              className="w-7 h-7 flex items-center justify-center text-muted-foreground shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {createMobilePickerOpen && (
                    <div className="mt-3">
                      <div className="relative">
                        <Input
                          type="text"
                          value={createProductSearch}
                          onChange={(e) => setCreateProductSearch(e.target.value)}
                          placeholder="Tìm theo tên hoặc mã sản phẩm..."
                          className="h-10 text-[14px] pr-9"
                        />
                        <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                      {/* Chua go tu khoa: hien DU danh sach san pham dang ban
                          (03/12: truoc day o trang thai nay khong hien gi ca
                          nen user tuong len don tren dien thoai thieu san
                          pham; ban desktop cung chi hien ket qua khi go, nhung
                          mobile mo picker la de chon nhanh nen phai thay het). */}
                      {createProductSearch.trim() === "" && (
                        <div className="mt-2 border border-border rounded-xl divide-y divide-border bg-background">
                          {products
                            .filter((p) => (p as any).status !== "INACTIVE")
                            .flatMap((p) =>
                              p.variants && p.variants.length > 0
                                ? p.variants.map((v) => ({ product: p, variant: v as ProductVariant }))
                                : [{ product: p, variant: undefined as ProductVariant | undefined }]
                            )
                            .map(({ product: p, variant: v }) => {
                              const stock = v?.availableStock ?? v?.stock ?? p.availableStock;
                              return (
                                <button
                                  key={v ? `${p.id}_${v.id}` : p.id}
                                  type="button"
                                  onClick={() => handleCreateAddProduct(p, v)}
                                  className="w-full text-left px-3 py-2.5 flex items-center justify-between gap-2"
                                >
                                  <span className="min-w-0">
                                    <span className="block truncate text-[13px]">{v ? `${p.name} - ${v.name}` : p.name}</span>
                                    <span className="block truncate text-xs text-muted-foreground">
                                      Mã: {v ? v.sku : p.sku}
                                      {typeof stock === "number" ? ` | Tồn: ${stock}` : ""}
                                    </span>
                                  </span>
                                  <span className="text-primary font-medium shrink-0 tabular-nums text-[13px]">
                                    {formatVND((v?.price ?? p.basePrice) || 0)}
                                  </span>
                                </button>
                              );
                            })}
                        </div>
                      )}
                      {createProductSearch.trim() !== "" && createMatchingItems.length > 0 && (
                        <div className="mt-2 border border-border rounded-xl divide-y divide-border bg-background">
                          {createMatchingItems.map((r) => (
                            <button
                              key={r.key}
                              type="button"
                              onClick={() => handleCreateAddProduct(r.product, r.variant)}
                              className="w-full text-left px-3 py-2.5 flex items-center justify-between gap-2"
                            >
                              <span className="min-w-0">
                                <span className="block truncate text-[13px]">{r.displayName}</span>
                                <span className="block truncate text-xs text-muted-foreground">
                                  {r.subText}
                                  {typeof r.stock === "number" ? ` | Tồn: ${r.stock}` : ""}
                                </span>
                              </span>
                              <span className="text-primary font-medium shrink-0 tabular-nums text-[13px]">
                                {formatVND(r.price)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      {createProductSearch.trim() !== "" && createMatchingItems.length === 0 && (
                        <p className="text-[13px] text-muted-foreground mt-2">
                          Không tìm thấy sản phẩm phù hợp
                        </p>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setCreateMobilePickerOpen((v) => !v)}
                    className="mt-3 w-full border border-dashed border-border rounded-xl py-2.5 text-[13px] flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> Thêm sản phẩm
                  </button>
                </div>
                <div className="bg-card rounded-2xl border border-border p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-semibold">Thanh toán</span>
                    <button
                      type="button"
                      onClick={() => setCreateMobilePayEditOpen((v) => !v)}
                      className="text-[13px] text-primary flex items-center gap-0.5"
                    >
                      {createMobilePayEditOpen ? "Đóng" : "Chỉnh sửa"}
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="mt-3 space-y-2 text-[13px]">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Tổng số tiền</span>
                      <span className="font-medium tabular-nums">{formatVND(createSubtotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Giảm giá</span>
                      <span className="font-medium text-green-600 tabular-nums">
                        {formatVND(createDiscount || 0)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Sau giảm giá</span>
                      <span className="font-medium tabular-nums">
                        {formatVND(Math.max(0, createSubtotal - (createDiscount || 0)))}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Phí vận chuyển</span>
                      <span className="font-medium tabular-nums">{formatVND(createShippingFee || 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Cần thanh toán</span>
                      <span className="font-semibold text-primary tabular-nums">{formatVND(createTotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{createPaymentSummary.label}</span>
                      <span
                        className={`font-medium tabular-nums ${
                          createPaymentSummary.kind === "paid"
                            ? "text-green-600"
                            : "text-[#0071E3]"
                        }`}
                      >
                        {formatVND(createPaymentSummary.amount)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Đã chuyển khoản</span>
                      <span className="font-medium text-green-600 tabular-nums">
                        {formatVND(createPaymentSummary.transferAmount)}
                      </span>
                    </div>
                  </div>
                  {createMobilePayEditOpen && (
                    <div className="mt-3 pt-3 border-t border-border space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label className="mb-1 block text-xs">Giảm giá</Label>
                          <Input
                            type="number"
                            min={0}
                            value={createDiscount || ""}
                            placeholder="0"
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => setCreateDiscount(Math.max(0, Number(e.target.value) || 0))}
                            className="h-10 text-[14px] tabular-nums"
                          />
                        </div>
                        <div>
                          <Label className="mb-1 block text-xs">Phí vận chuyển</Label>
                          <Input
                            type="number"
                            min={0}
                            value={createShippingFee || ""}
                            placeholder="0"
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => setCreateShippingFee(Math.max(0, Number(e.target.value) || 0))}
                            className="h-10 text-[14px] tabular-nums"
                          />
                        </div>
                      </div>
                      <div>
                        <Label className="mb-1 block text-xs">Thanh toán</Label>
                        <select
                          value={createPaymentMethod}
                          onChange={(e) => setCreatePaymentMethod(e.target.value as "COD" | "BANK_TRANSFER")}
                          className="w-full h-10 px-3 bg-background border border-input rounded-md text-[14px] outline-none"
                        >
                          <option value="COD">COD (tiền mặt)</option>
                          <option value="BANK_TRANSFER">Chuyển khoản</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>
                <div className="bg-card rounded-2xl border border-border p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-semibold">Ghi chú</span>
                  </div>
                  {createInternalNote.trim() === "" && !createMobileNoteOpen ? (
                    <button
                      type="button"
                      onClick={() => setCreateMobileNoteOpen(true)}
                      className="mt-3 w-full border border-dashed border-border rounded-xl py-2.5 text-[13px] flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" /> Thêm ghi chú
                    </button>
                  ) : (
                    <textarea
                      rows={2}
                      value={createInternalNote}
                      onChange={(e) => setCreateInternalNote(e.target.value)}
                      placeholder="Ghi chú cho nhân viên xử lý đơn..."
                      className="mt-3 w-full px-3 py-2 bg-background border border-input rounded-xl text-[14px] outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none"
                    />
                  )}
                  <div className="mt-3">
                    <Label className="mb-1 block text-xs">Ghi chú in trên đơn</Label>
                    <Input
                      type="text"
                      value={createPrintNote}
                      onChange={(e) => setCreatePrintNote(e.target.value)}
                      placeholder="Ghi chú in trên đơn (không bắt buộc)"
                      className="h-10 text-[14px]"
                    />
                  </div>
                </div>
                <div className="bg-card rounded-2xl border border-border p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-semibold">Thông tin vận chuyển</span>
                    <button
                      type="button"
                      onClick={() => setCreateMobileShipEditOpen((v) => !v)}
                      className="text-[13px] text-primary flex items-center gap-0.5"
                    >
                      {createMobileShipEditOpen ? "Đóng" : "Chỉnh sửa"}
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="mt-3 space-y-3">
                    <div>
                      <Label className="mb-1 block text-xs">Tên khách hàng</Label>
                      <Input
                        type="text"
                        value={createCustName}
                        onChange={(e) => setCreateCustName(e.target.value)}
                        placeholder="Nhập họ và tên..."
                        className="h-10 text-[14px]"
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block text-xs">Số điện thoại</Label>
                      <Input
                        type="text"
                        value={createCustPhone}
                        onChange={(e) => setCreateCustPhone(e.target.value)}
                        placeholder="Ví dụ: 0987654321..."
                        className="h-10 text-[14px] tabular-nums"
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block text-xs">Địa chỉ giao hàng</Label>
                      <AddressPicker
                        value={createAddressValue}
                        onChange={(v) => {
                          setCreateAddressValue(v);
                          setCreateCustAddress(buildFullAddress(v));
                        }}
                      />
                    </div>
                    {createMobileShipEditOpen && (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label className="mb-1 block text-xs">Kênh bán</Label>
                          <select
                            value={createChannelId}
                            onChange={(e) => setCreateChannelId(e.target.value)}
                            className="w-full h-10 px-2 bg-background border border-input rounded-md text-[13px] outline-none"
                          >
                            {(channels || []).map((c: any) => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <Label className="mb-1 block text-xs">Kho xuất</Label>
                          <select
                            value={createWarehouseId}
                            onChange={(e) => setCreateWarehouseId(e.target.value)}
                            className="w-full h-10 px-2 bg-background border border-input rounded-md text-[13px] outline-none"
                          >
                            {(warehouses || []).map((w: any) => (
                              <option key={w.id} value={w.id}>{w.name} — {w.code}{w.isDefault ? " (Mặc định)" : ""}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="shrink-0 border-t border-border bg-background px-3 pt-2.5" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
                {createError && <p className="mb-2 text-[13px] text-destructive">{createError}</p>}
                <div className="flex items-center gap-3">
                  <div className="shrink-0 leading-tight">
                    <div className="text-[11px] text-[#6E6E73]">{createPaymentSummary.label}</div>
                    <div className="text-[15px] font-semibold tabular-nums">{formatVND(createPaymentSummary.amount)}</div>
                  </div>
                  <button
                    type="button"
                    onClick={handleConfirmCreate}
                    disabled={isCreating}
                    className="h-11 min-w-0 flex-1 rounded-full bg-[#0071E3] text-[14px] font-semibold text-white disabled:opacity-50"
                  >
                    {isCreating ? "Đang tạo..." : "Lưu"}
                  </button>
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-3 text-[13px] max-md:hidden">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="mb-1 block text-xs">Tên khách hàng</Label>
                  <Input
                    type="text"
                    value={createCustName}
                    onChange={(e) => setCreateCustName(e.target.value)}
                    placeholder="Nhập họ và tên..."
                    className="h-9 text-[13px]"
                  />
                </div>
                <div>
                  <Label className="mb-1 block text-xs">Số điện thoại</Label>
                  <Input
                    type="text"
                    value={createCustPhone}
                    onChange={(e) => setCreateCustPhone(e.target.value)}
                    placeholder="Ví dụ: 0987654321..."
                    className="h-9 text-[13px] tabular-nums"
                  />
                </div>
              </div>
              <div>
                <Label className="mb-1 block text-xs">Địa chỉ giao hàng</Label>
                <AddressPicker
                value={createAddressValue}
                onChange={(v) => {
                  setCreateAddressValue(v);
                  setCreateCustAddress(buildFullAddress(v));
                }}
                      />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="mb-1 block text-xs">Kênh bán</Label>
                  <Select value={createChannelId} onValueChange={setCreateChannelId}>
                    <SelectTrigger className="h-9 text-[13px]">
                      <SelectValue placeholder="Fanpage Facebook" />
                    </SelectTrigger>
                    <SelectContent>
                      {(channels || []).map((c: any) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="mb-1 block text-xs">Kho xuất</Label>
                  <Select value={createWarehouseId} onValueChange={setCreateWarehouseId}>
                    <SelectTrigger className="h-9 text-[13px]">
                      <SelectValue placeholder="Chọn kho xuất" />
                    </SelectTrigger>
                    <SelectContent>
                      {(warehouses || []).map((w) => (
                        <SelectItem key={w.id} value={w.id}>
                          {w.name} — {w.code}{w.isDefault ? " (Mặc định)" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label className="mb-1 block text-xs">Sản phẩm</Label>
                <div className="relative">
                  <Input
                    type="text"
                    value={createProductSearch}
                    onChange={(e) => setCreateProductSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (createMatchingItems.length > 0) {
                          const top = createMatchingItems[0];
                          handleCreateAddProduct(top.product, top.variant);
                        }
                      }
                    }}
                    placeholder="Tìm theo tên hoặc mã sản phẩm..."
                    className="h-9 text-[13px]"
                  />
                  {createProductSearch.trim() && createMatchingItems.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-popover border border-border rounded-lg shadow-lg z-10 max-h-56 overflow-y-auto py-1">
                      {createMatchingItems.map((r) => (
                        <button
                          key={r.key}
                          type="button"
                          onClick={() => handleCreateAddProduct(r.product, r.variant)}
                          className="w-full text-left px-3 py-2 hover:bg-accent flex items-center justify-between gap-2"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-foreground">{r.displayName}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {r.subText}
                              {typeof r.stock === "number" ? ` | Tồn: ${r.stock}` : ""}
                            </span>
                          </span>
                          <span className="text-primary font-medium shrink-0 tabular-nums">
                            {formatVND(r.price)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {createItems.length === 0 ? (
                  <p className="text-xs text-muted-foreground mt-2">
                    Chưa có sản phẩm — có thể lưu đơn rồi thêm sau trong chi tiết đơn.
                  </p>
                ) : (
                  <div className="mt-2 border border-border rounded-lg divide-y divide-border">
                    {createItems.map((it, idx) => (
                      <div key={it.id || idx} className="flex items-center gap-2 px-3 py-2">
                        <span className="flex-1 min-w-0">
                          <span className="block truncate text-foreground">{it.productName}</span>
                          <span className="block text-xs text-muted-foreground">{it.sku}</span>
                        </span>
                        <span className="flex items-center gap-1 shrink-0">
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            onClick={() => handleCreateUpdateItemQty(idx, it.quantity - 1)}
                            className="h-6 w-6"
                          >
                            −
                          </Button>
                          <span className="w-7 text-center tabular-nums">{it.quantity}</span>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            onClick={() => handleCreateUpdateItemQty(idx, it.quantity + 1)}
                            className="h-6 w-6"
                          >
                            +
                          </Button>
                        </span>
                        <Input
                          type="number"
                          min={0}
                          value={it.unitPrice || ""}
                          placeholder="0"
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => handleCreateUpdateItemPrice(idx, Number(e.target.value) || 0)}
                          className="h-8 w-24 px-2 text-right text-[13px] tabular-nums"
                        />
                        <span className="w-20 text-right font-medium tabular-nums shrink-0">
                          {formatVND(it.totalPrice)}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => handleCreateRemoveItem(idx)}
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <Label className="mb-1 block text-xs">Phí vận chuyển</Label>
                  <Input
                    type="number"
                    min={0}
                    value={createShippingFee || ""}
                    placeholder="0"
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setCreateShippingFee(Math.max(0, Number(e.target.value) || 0))}
                    className="h-9 text-[13px] tabular-nums"
                  />
                </div>
                <div>
                  <Label className="mb-1 block text-xs">Giảm giá</Label>
                  <Input
                    type="number"
                    min={0}
                    value={createDiscount || ""}
                    placeholder="0"
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setCreateDiscount(Math.max(0, Number(e.target.value) || 0))}
                    className="h-9 text-[13px] tabular-nums"
                  />
                </div>
                <div>
                  <Label className="mb-1 block text-xs">Thanh toán</Label>
                  <Select
                    value={createPaymentMethod}
                    onValueChange={(v) => setCreatePaymentMethod(v as "COD" | "BANK_TRANSFER")}
                  >
                    <SelectTrigger className="h-9 text-[13px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="COD">COD (tiền mặt)</SelectItem>
                      <SelectItem value="BANK_TRANSFER">Chuyển khoản</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label className="mb-1 block text-xs">Ghi chú nội bộ</Label>
                <textarea
                  rows={2}
                  value={createInternalNote}
                  onChange={(e) => setCreateInternalNote(e.target.value)}
                  placeholder="Ghi chú cho nhân viên xử lý đơn..."
                  className="w-full px-3 py-2 bg-background border border-input rounded-md text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="mb-1 block text-xs">Ghi chú in trên đơn</Label>
                  <Input
                    type="text"
                    value={createPrintNote}
                    onChange={(e) => setCreatePrintNote(e.target.value)}
                    placeholder="Ghi chú in trên đơn (không bắt buộc)"
                    className="h-9 text-[13px]"
                  />
                </div>
                <div>
                  <Label className="mb-1 block text-xs">
                    Thẻ (cách nhau bằng dấu phẩy)
                  </Label>
                  <Input
                    type="text"
                    value={createTags}
                    onChange={(e) => setCreateTags(e.target.value)}
                    placeholder="Ví dụ: Khách quen, Ưu tiên"
                    className="h-9 text-[13px]"
                  />
                </div>
              </div>
              <div className="bg-muted rounded-lg px-4 py-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Tạm tính</span>
                  <span className="tabular-nums">{formatVND(createSubtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Phí vận chuyển</span>
                  <span className="tabular-nums">{formatVND(createShippingFee || 0)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Giảm giá</span>
                  <span className="tabular-nums">-{formatVND(createDiscount || 0)}</span>
                </div>
              </div>
              {createError && <p className="text-[13px] text-destructive">{createError}</p>}
            </div>
            <DialogFooter className="shrink-0 items-center border-t border-border px-4 py-2.5 max-md:hidden sm:justify-between">
              <div className="mr-auto leading-tight">
                <div className="text-[11px] text-[#6E6E73]">{createPaymentSummary.label}</div>
                <div className="text-[15px] font-semibold tabular-nums">{formatVND(createPaymentSummary.amount)}</div>
              </div>
              <Button variant="outline" onClick={() => setIsModalOpen(false)} disabled={isCreating} className="rounded-full text-[13px]">
                Hủy bỏ
              </Button>
              <Button onClick={handleConfirmCreate} disabled={isCreating} className="rounded-full bg-[#0071E3] px-5 text-[13px] font-semibold hover:bg-[#0077ED]">
                {isCreating ? "Đang tạo..." : "Tạo đơn"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {/* Toast nhẹ thay cho alert() */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-[80] bg-primary text-primary-foreground text-sm px-4 py-2.5 rounded-full shadow-lg">
          {toast}
        </div>
      )}

      {/* Dialog Chỉnh Sửa Thông Tin Khách Hàng & Đơn Hàng */}
      {editingOrderCustomer && (
        <Dialog open={!!editingOrderCustomer} onOpenChange={(v) => { if (!v) setEditingOrderCustomer(null); }}>
          <DialogContent className="w-full max-w-md gap-0 overflow-hidden p-0">
            {/* Header */}
            <DialogHeader className="flex-row items-center gap-2 space-y-0 border-b bg-muted/70 px-5 py-4 text-left">
              <User className="h-4 w-4 text-muted-foreground" />
              <div>
                <DialogTitle className="text-sm font-semibold">
                  Sửa thông tin khách hàng
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Đơn hàng #{editingOrderCustomer.code || (editingOrderCustomer as any).orderCode}
                </DialogDescription>
              </div>
            </DialogHeader>

            {/* Form */}
            <form onSubmit={handleSaveOrderCustomer} className="p-5 space-y-3.5 text-xs">
              <div>
                <Label className="mb-1 block text-xs">
                  Tên khách hàng <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <Input
                    type="text"
                    required
                    value={editCustName}
                    onChange={(e) => setEditCustName(e.target.value)}
                    placeholder="Nhập họ và tên..."
                    className="h-9 pl-8 text-xs font-medium"
                  />
                </div>
              </div>

              <div>
                <Label className="mb-1 block text-xs">
                  Số điện thoại <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <Input
                    type="text"
                    required
                    value={editCustPhone}
                    onChange={(e) => setEditCustPhone(e.target.value)}
                    placeholder="Ví dụ: 0987654321..."
                    className="h-9 pl-8 text-xs font-medium tabular-nums"
                  />
                </div>
                {editCustPhone && (
                  <div className="mt-1 flex items-center space-x-1.5">
                    <span className="text-xs text-muted-foreground">Nhà mạng:</span>
                    {renderSimCarrierBadge(editCustPhone)}
                  </div>
                )}
              </div>

              <div>
                <Label className="mb-1 block text-xs">
                  Địa chỉ giao hàng đầy đủ
                </Label>
                <textarea
                  rows={3}
                  value={editCustAddress}
                  onChange={(e) => setEditCustAddress(e.target.value)}
                  placeholder="Số nhà, tên đường, phường/xã, quận/huyện, tỉnh/thành phố..."
                  className="w-full p-2.5 bg-background border border-input rounded-lg text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none leading-relaxed"
                />
              </div>

              <div>
                <Label className="mb-1 block text-xs">
                  Ghi chú đơn hàng / In ấn
                </Label>
                <textarea
                  rows={2}
                  value={editCustNote}
                  onChange={(e) => setEditCustNote(e.target.value)}
                  placeholder="Ghi chú in trên gói hàng hoặc dặn shipper..."
                  className="w-full p-2.5 bg-background border border-input rounded-lg text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none"
                />
              </div>

              {/* Actions */}
              <DialogFooter className="border-t border-border pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setEditingOrderCustomer(null)}
                >
                  Hủy bỏ
                </Button>
                <Button type="submit">
                  Lưu thông tin
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Modal Chỉnh Sửa Chi Tiết Toàn Diện Đơn Hàng Chuẩn Pancake */}
      {selectedOrderToEdit && (
        <OrderPancakeDetailModal
          isOpen={!!selectedOrderToEdit}
          order={selectedOrderToEdit}
          onClose={() => setSelectedOrderToEdit(null)}
          onSave={() => {
            setSelectedOrderToEdit(null);
          }}
          onPrintSpxLabel={(o) => setLabelPrintOrders([o])}
        />
      )}

      {/* Modal In nhan van don SPX theo mau Pancake */}
      <SpxLabelPrintModal
        orders={labelPrintOrders}
        onClose={() => setLabelPrintOrders(null)}
      />

      {/* Modal xác nhận hủy đơn */}
      {orderToCancel && (
        <CancelOrderModal order={orderToCancel} onClose={() => setOrderToCancel(null)} />
      )}

      {/* Vùng in phiếu 80mm: chỉ hiện khi in (xem CSS @media print bên dưới) */}
      <style>{`
        @page { size: 80mm auto; margin: 0; }
        @media screen {
          #omnicrm-print-area { display: none; }
        }
        @media print {
          body * { visibility: hidden !important; }
          #omnicrm-print-area, #omnicrm-print-area * { visibility: visible !important; }
          #omnicrm-print-area { display: block !important; position: absolute; left: 0; top: 0; width: 80mm; }
          #omnicrm-print-area .receipt-80mm { page-break-after: always; }
          #omnicrm-print-area .receipt-80mm:last-child { page-break-after: auto; }
        }
      `}</style>
      {printOrders && printOrders.length > 0 && (
        <div id="omnicrm-print-area">
          {printOrders.map((o) => {
            const code = o.code || (o as any).orderCode || o.id.replace(/^order_/, "");
            const itemsTotal = (o.items || []).reduce(
              (s, it) => s + (it.totalPrice ?? it.unitPrice * it.quantity),
              0
            );
            const subtotal = o.subtotal ?? itemsTotal;
            const created = o.createdAt ? new Date(o.createdAt) : null;
            const createdText =
              created && !isNaN(created.getTime())
                ? created.toLocaleString("vi-VN", {
                    day: "2-digit",
                    month: "2-digit",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "";
            return (
              <div
                key={o.id}
                className="receipt-80mm"
                style={{
                  width: "72mm",
                  margin: "0 auto",
                  padding: "2mm 0 4mm",
                  fontFamily: "Arial, sans-serif",
                  fontSize: "12px",
                  lineHeight: 1.5,
                  color: "#000",
                }}
              >
                <div style={{ textAlign: "center", fontWeight: 700, fontSize: "15px" }}>
                  GIA VỊ KINH MÔN
                </div>
                <div style={{ textAlign: "center", fontSize: "11px" }}>Phiếu giao hàng</div>
                <div style={{ textAlign: "center", fontWeight: 700, fontSize: "14px", margin: "2mm 0" }}>
                  #{code}
                </div>
                {createdText && (
                  <div style={{ textAlign: "center", fontSize: "11px" }}>{createdText}</div>
                )}
                <div style={{ borderTop: "1px dashed #000", margin: "2mm 0" }} />
                <div>
                  <strong>Khách:</strong> {o.customerName || "-"}
                </div>
                <div>
                  <strong>SĐT:</strong> {o.customerPhone || "-"}
                </div>
                <div>
                  <strong>Địa chỉ:</strong> {o.customerAddress || o.fullAddress || "-"}
                </div>
                {(o.receiverName || o.receiverPhone) && (
                  <div>
                    <strong>Người nhận:</strong> {o.receiverName || o.customerName}
                    {o.receiverPhone ? ` - ${o.receiverPhone}` : ""}
                  </div>
                )}
                <div style={{ borderTop: "1px dashed #000", margin: "2mm 0" }} />
                {(o.items || []).map((it, idx) => (
                  <div key={it.id || idx}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span>{it.productName || it.sku}</span>
                      <span>{formatVND(it.totalPrice ?? it.unitPrice * it.quantity)}</span>
                    </div>
                    <div style={{ fontSize: "11px", color: "#333" }}>
                      {formatVND(it.unitPrice)} x {it.quantity}
                    </div>
                  </div>
                ))}
                {(o.items || []).length === 0 && <div>Chưa có sản phẩm</div>}
                <div style={{ borderTop: "1px dashed #000", margin: "2mm 0" }} />
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Tạm tính</span>
                  <span>{formatVND(subtotal)}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Phí vận chuyển</span>
                  <span>{formatVND(o.shippingFee)}</span>
                </div>
                {o.discount ? (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>Giảm giá</span>
                    <span>-{formatVND(o.discount)}</span>
                  </div>
                ) : null}
                <div
                  style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: "14px" }}
                >
                  <span>Tổng tiền</span>
                  <span>{formatVND(o.totalAmount)}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
                  <span>Tiền cần thu (COD)</span>
                  <span>{formatVND(o.codAmount ?? o.totalAmount)}</span>
                </div>
                <div>
                  Thanh toán: {o.paymentMethod === "BANK_TRANSFER" ? "Chuyển khoản" : "COD (tiền mặt)"}
                </div>
                {hasCarrierWaybill(o) && (
                  <div>
                    Vận chuyển: {o.carrierProvider}
                    {o.carrierTrackingCode ? ` - ${o.carrierTrackingCode}` : ""}
                  </div>
                )}
                <div style={{ borderTop: "1px dashed #000", margin: "2mm 0" }} />
                <div style={{ textAlign: "center", fontSize: "11px" }}>
                  Cảm ơn quý khách đã mua hàng!
                </div>
              </div>
            );
          })}
        </div>
      )}
      {/* MOBILE kieu Pancake: nut "+" tron xanh noi goc phai duoi de tao don moi.
          Chi hien duoi md; desktop dung nut "Tao don" o thanh cong cu. */}
      <button
        type="button"
        aria-label="Tạo đơn"
        onClick={openCreateOrderModal}
        className="md:hidden fixed bottom-20 right-4 z-40 w-14 h-14 rounded-full bg-[#0071E3] text-white shadow-lg flex items-center justify-center active:bg-[#0062C4]"
      >
        <Plus className="w-7 h-7" />
      </button>
    </div>
  );
}

