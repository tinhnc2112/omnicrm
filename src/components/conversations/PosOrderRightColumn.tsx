"use client";

import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { Plus, Minus, Trash2, ExternalLink, X, User, Phone, MapPin, RefreshCw, Copy, Check, Truck, Package } from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import { CarrierProvider, Order, Product, ProductVariant } from "@/types";
import { CustomerAvatar } from "./CustomerAvatar";
import { getFacebookProfileOrSearchUrl } from "@/lib/facebookUrlHelper";
import { extractAddressCandidates } from "@/lib/addressCandidates";
import { formatAddressCandidateTime, type AddressCandidate } from "@/lib/addressCandidateTypes";
import {
  AddressPicker,
  AddressCandidateList,
  addressPickerValueFromParsed,
  addressPickerValueFromParts,
  buildFullAddress,
  EMPTY_ADDRESS,
  hasAddressPickerValue,
  sameAddressPickerValue,
  type AddressPickerValue,
} from "@/components/orders/AddressPicker";
import { baseProductName } from "@/lib/utils";
import { AUTO_SYNC_ENABLED } from "@/lib/autoSyncConfig";
import dynamic from "next/dynamic";
const OrderPancakeDetailModal = dynamic(
  () => import("../modals/OrderPancakeDetailModal").then((m) => m.OrderPancakeDetailModal),
  { ssr: false }
);
const SpxLabelPrintModal = dynamic(
  () => import("../modals/SpxLabelPrintModal").then((m) => m.SpxLabelPrintModal),
  { ssr: false }
);
import {
  getOrderPaymentSummary,
  sanitizeInternalNote,
} from "@/lib/orderPayment";

// ---------- Đơn hàng của khách + hành trình SPX trong cuộc trò chuyện ----------
// (kiểu Pancake: mở hội thoại là thấy ngay đơn + hành trình của khách đó.)
// Bản sao y hệt logic cột Hành trình ở tab Đơn hàng (app/orders/page.tsx):
// route track bắt buộc có orderId; mốc mới nhất lấy tracking_name;
// giờ SPX là timestamp "giờ treo tường" nên format theo UTC, KHÔNG cộng 7h.
type SpxJourneyEvent = { desc: string; time: string };
type SpxJourneyInfo = {
  latest: SpxJourneyEvent;
  events: SpxJourneyEvent[];
  fetchedAt: number;
  error?: string;
};
const JOURNEY_TRACKABLE_STATUSES = ["WAITING_SHIPPER", "SHIPPED", "DELIVERED"];
const JOURNEY_AUTOFETCH_MAX = 5;
const JOURNEY_AUTOFETCH_GAP_MS = 500;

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

function normalizeJourneyEvents(data: any): SpxJourneyEvent[] {
  const raw: any[] = Array.isArray(data?.events)
    ? data.events
    : Array.isArray(data?.tracking_info)
      ? data.tracking_info
      : [];
  const events: SpxJourneyEvent[] = [];
  for (const e of raw) {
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

const ORDER_STATUS_LABELS: Record<string, string> = {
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

const CARRIER_SHORT_LABEL: Record<string, string> = {
  SPX: "SPX",
  GHN: "GHN",
  GHTK: "GHTK",
  VIETTEL_POST: "Viettel",
  JT_EXPRESS: "J&T",
};

function formatOrderDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(d);
  } catch {
    return "";
  }
}

// So SĐT: bỏ ký tự không phải số, 84 -> 0, so 9 số cuối (khách có thể lưu
// 84... trong đơn nhưng 0... trong hồ sơ khách, hoặc ngược lại).
function normPhone(p?: string): string {
  const d = (p || "").replace(/\D/g, "").replace(/^84/, "0");
  return d.length >= 9 ? d.slice(-9) : d;
}

export function PosOrderRightColumn() {
  const {
    activeConv,
    customerRecord,
    conversationMessages,
    updateCustomer,
    warehouses,
    products,
    activeRightTab,
    setActiveRightTab,
    draftOrder,
    setDraftField,
    addOrderItem,
    updateOrderItemQty,
    updateOrderItemPrice,
    removeOrderItem,
    submitCreateOrder,
    updateOrderInfo,
    resetDraftOrder,
    ordersById,
    fetchOrdersPage,
  } = useCrmStore(
    useShallow((s) => {
      const conv =
        s.conversations.find((c) => c.id === s.selectedConversationId) ||
        s.conversations[0];
      return {
        activeConv: conv,
        customerRecord: conv ? s.customers[conv.customerId] : undefined,
        conversationMessages: conv ? s.messages[conv.id] : undefined,
        updateCustomer: s.updateCustomer,
        warehouses: s.warehouses,
        products: s.products,
        activeRightTab: s.activeRightTab,
        setActiveRightTab: s.setActiveRightTab,
        draftOrder: s.draftOrder,
        setDraftField: s.setDraftField,
        addOrderItem: s.addOrderItem,
        updateOrderItemQty: s.updateOrderItemQty,
        updateOrderItemPrice: s.updateOrderItemPrice,
        removeOrderItem: s.removeOrderItem,
        submitCreateOrder: s.submitCreateOrder,
        updateOrderInfo: s.updateOrderInfo,
        resetDraftOrder: s.resetDraftOrder,
        ordersById: s.ordersById,
        fetchOrdersPage: s.fetchOrdersPage,
      };
    })
  );
  const orders = useMemo(() => Object.values(ordersById), [ordersById]);

  const [productSearch, setProductSearch] = useState("");
  const [createdOrderCode, setCreatedOrderCode] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [createdOrderReused, setCreatedOrderReused] = useState(false);
  const [viewingOrder, setViewingOrder] = useState<Order | null>(null);
  // In don = in nhan van don SPX theo mau Pancake (mo tu chi tiet don).
  const [labelPrintOrder, setLabelPrintOrder] = useState<Order | null>(null);
  // Hành trình SPX của đơn khách (mốc thật từ POST /api/spx action "track").
  const [journeyByOrder, setJourneyByOrder] = useState<Record<string, SpxJourneyInfo>>({});
  const [journeyLoadingIds, setJourneyLoadingIds] = useState<Record<string, boolean>>({});
  const [copiedTrackingId, setCopiedTrackingId] = useState<string | null>(null);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const journeyFetchingRef = useRef<Set<string>>(new Set());
  const journeyFetchedIdsRef = useRef<Set<string>>(new Set());
  const ordersFetchedRef = useRef<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showAddressSuggest, setShowAddressSuggest] = useState(false);

  // Ghi chú khách hàng: gõ nháp ở local, tự lưu debounce 700ms + lưu ngay khi rời ô
  // (trước đây PATCH từng phím — vừa nhiều request vừa dễ lệch thứ tự khi gõ nhanh
  // rồi chuyển hội thoại ngay, có thể mất chữ cuối).
  const [notesDraft, setNotesDraft] = useState("");
  const [notesSavedTick, setNotesSavedTick] = useState(false);
  const notesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notesSavedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Modal chỉnh sửa thông tin khách hàng
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [modalCustomerName, setModalCustomerName] = useState("");
  const [modalCustomerPhone, setModalCustomerPhone] = useState("");
  const [modalCustomerEmail, setModalCustomerEmail] = useState("");
  const [modalCustomerDob, setModalCustomerDob] = useState("");
  const [modalCustomerGender, setModalCustomerGender] = useState<"Nữ" | "Nam" | "Khác">("Nữ");
  const [modalCustomerAddress, setModalCustomerAddress] = useState("");
  const [modalCustomerNotes, setModalCustomerNotes] = useState("");

  const openCustomerModal = () => {
    if (!customer) return;
    setModalCustomerName(customer.name || "");
    setModalCustomerPhone(customer.phone || "");
    setModalCustomerEmail(customer.email || "");
    setModalCustomerDob(customer.dob || "");
    setModalCustomerGender(customer.gender === "MALE" ? "Nam" : customer.gender === "OTHER" ? "Khác" : "Nữ");
    setModalCustomerAddress(customer.fullAddress || customer.detailAddress || "");
    setModalCustomerNotes(customer.notes || "");
    setIsCustomerModalOpen(true);
  };

  const handleSaveCustomerModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;
    updateCustomer(customer.id, {
      name: modalCustomerName.trim(),
      phone: modalCustomerPhone.trim(),
      email: modalCustomerEmail.trim(),
      dob: modalCustomerDob.trim(),
      gender: modalCustomerGender === "Nam" ? "MALE" : modalCustomerGender === "Khác" ? "OTHER" : "FEMALE",
      fullAddress: modalCustomerAddress.trim(),
      detailAddress: modalCustomerAddress.trim(),
      notes: modalCustomerNotes.trim(),
    });
    setIsCustomerModalOpen(false);
  };

  const matchingItems = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    if (!query) return [];

    interface SearchItemResult {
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

    const items: SearchItemResult[] = [];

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
          else if (pName.includes(query)) {
            score = 30;
          }

          if (score > 0) {
            items.push({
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
          items.push({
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

    return items.sort((a, b) => b.score - a.score);
  }, [products, productSearch]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (matchingItems.length > 0) {
      const top = matchingItems[0];
      addOrderItem(top.product, 1, top.variant);
      setProductSearch("");
    }
  };

  const customer = activeConv
    ? customerRecord || {
        id: activeConv.customerId,
        name: activeConv.customerName || "Khách Hàng Facebook",
        phone: activeConv.customerPhone || "",
        carrier: "Khác" as const,
        avatar: activeConv.customerAvatar || "",
        province: "",
        district: "",
        ward: "",
        detailAddress: "",
        fullAddress: "",
        totalOrders: 0,
        totalSpent: 0,
        returnRate: 0,
        isBlacklisted: false,
      }
    : null;

  // Ghi chú khách hàng: đồng bộ bản nháp khi đổi khách; lưu debounce + lưu khi rời ô.
  useEffect(() => {
    if (notesTimerRef.current) clearTimeout(notesTimerRef.current);
    setNotesDraft(customer?.notes || "");
    setNotesSavedTick(false);
  }, [customer?.id]);

  const saveCustomerNotes = (value: string) => {
    if (!customer) return;
    if (value === (customer.notes || "")) return;
    updateCustomer(customer.id, { notes: value });
    setNotesSavedTick(true);
    if (notesSavedTimerRef.current) clearTimeout(notesSavedTimerRef.current);
    notesSavedTimerRef.current = setTimeout(() => setNotesSavedTick(false), 2000);
  };

  // Địa chỉ POS là DRAFT của đơn, tách khỏi hồ sơ khách:
  // - Tạo mới (kể cả đơn NEW tự tạo còn trống địa chỉ): tự áp địa chỉ
  //   khách gửi mới nhất trong hội thoại; không nhận diện được mới dùng
  //   địa chỉ hồ sơ và ghi nhãn rõ.
  // - Đơn NEW đã có địa chỉ lưu sẵn: coi như sửa đơn, giữ địa chỉ đơn;
  //   địa chỉ khách gửi chỉ là gợi ý khi bấm vào khu vực địa chỉ.
  // - Đã sửa tay thì poll/bấm lại không tự ghi đè.
  const detectedAddresses = useMemo(
    () => extractAddressCandidates(conversationMessages || [], 5),
    [conversationMessages]
  );
  const posOpenNewOrder = useMemo(() => {
    if (!customer) return null;
    const phone = normPhone(customer.phone);
    return (
      (orders || [])
        .filter((o) => {
          if (o.status !== "NEW") return false;
          if (customer.id && o.customerId === customer.id) return true;
          return !!phone && normPhone(o.customerPhone) === phone;
        })
        .sort(
          (a, b) =>
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        )[0] || null
    );
  }, [orders, customer?.id, customer?.phone]);
  const posSavedOrderAddress = useMemo(() => {
    if (!posOpenNewOrder) return EMPTY_ADDRESS;
    const value = addressPickerValueFromParts({
      province: posOpenNewOrder.province,
      district: posOpenNewOrder.district,
      ward: posOpenNewOrder.ward,
      detail: posOpenNewOrder.detailAddress,
    });
    if (hasAddressPickerValue(value)) return value;
    const full = (posOpenNewOrder.customerAddress || posOpenNewOrder.fullAddress || "").trim();
    return full ? { ...EMPTY_ADDRESS, detail: full } : EMPTY_ADDRESS;
  }, [posOpenNewOrder]);
  const posProfileAddress = useMemo(
    () =>
      addressPickerValueFromParts({
        province: customer?.province,
        district: customer?.district,
        ward: customer?.ward,
        detail: customer?.detailAddress,
      }),
    [customer?.province, customer?.district, customer?.ward, customer?.detailAddress]
  );
  const posAddressContextKey = `${activeConv?.id || ""}|${customer?.id || ""}`;
  const [posAddressState, setPosAddressState] = useState<{
    key: string;
    value: AddressPickerValue;
    source: "empty" | "message" | "profile" | "order" | "manual";
    candidateId: string;
    touched: boolean;
  }>({ key: "", value: EMPTY_ADDRESS, source: "empty", candidateId: "", touched: false });

  useEffect(() => {
    const latest = detectedAddresses[0] || null;
    setPosAddressState((prev) => {
      if (prev.key !== posAddressContextKey) {
        if (hasAddressPickerValue(posSavedOrderAddress)) {
          return {
            key: posAddressContextKey,
            value: posSavedOrderAddress,
            source: "order",
            candidateId: "",
            touched: false,
          };
        }
        if (latest) {
          return {
            key: posAddressContextKey,
            value: addressPickerValueFromParsed(latest),
            source: "message",
            candidateId: latest.id,
            touched: false,
          };
        }
        if (hasAddressPickerValue(posProfileAddress)) {
          return {
            key: posAddressContextKey,
            value: posProfileAddress,
            source: "profile",
            candidateId: "",
            touched: false,
          };
        }
        return {
          key: posAddressContextKey,
          value: EMPTY_ADDRESS,
          source: "empty",
          candidateId: "",
          touched: false,
        };
      }
      if (prev.touched) return prev;
      // Đơn NEW có địa chỉ lưu sẵn vừa tải xong: chuyển sang chế độ sửa,
      // không để địa chỉ tự nhận diện ghi đè địa chỉ của đơn.
      if (hasAddressPickerValue(posSavedOrderAddress) && prev.source !== "order") {
        return {
          ...prev,
          value: posSavedOrderAddress,
          source: "order",
          candidateId: "",
        };
      }
      // Tin nhắn tải chậm: khi nhận diện được địa chỉ khách gửi thì thay
      // fallback hồ sơ/trống. Đã áp một địa chỉ từ tin nhắn rồi thì không
      // tự đổi sang địa chỉ mới hơn trong lúc đang xem; chỉ hiện gợi ý.
      if (
        !hasAddressPickerValue(posSavedOrderAddress) &&
        latest &&
        (prev.source === "empty" || prev.source === "profile")
      ) {
        return {
          ...prev,
          value: addressPickerValueFromParsed(latest),
          source: "message",
          candidateId: latest.id,
        };
      }
      if (
        !hasAddressPickerValue(posSavedOrderAddress) &&
        prev.source === "empty" &&
        hasAddressPickerValue(posProfileAddress)
      ) {
        return { ...prev, value: posProfileAddress, source: "profile" };
      }
      return prev;
    });
  }, [
    posAddressContextKey,
    detectedAddresses,
    posSavedOrderAddress,
    posProfileAddress,
  ]);

  const posAddress =
    posAddressState.key === posAddressContextKey
      ? posAddressState.value
      : hasAddressPickerValue(posSavedOrderAddress)
        ? posSavedOrderAddress
        : detectedAddresses[0]
          ? addressPickerValueFromParsed(detectedAddresses[0])
          : posProfileAddress;
  const posAddressSource =
    posAddressState.key === posAddressContextKey
      ? posAddressState.source
      : hasAddressPickerValue(posSavedOrderAddress)
        ? "order"
        : detectedAddresses[0]
          ? "message"
          : hasAddressPickerValue(posProfileAddress)
            ? "profile"
            : "empty";
  const posSelectedCandidate =
    detectedAddresses.find((c) => c.id === posAddressState.candidateId) ||
    (posAddressSource === "message" ? detectedAddresses[0] : undefined);
  const posHasNewerCandidate =
    !!detectedAddresses[0] &&
    posAddressSource !== "manual" &&
    !sameAddressPickerValue(
      posAddress,
      addressPickerValueFromParsed(detectedAddresses[0])
    );

  const handlePosAddressChange = (v: AddressPickerValue) => {
    setPosAddressState({
      key: posAddressContextKey,
      value: v,
      source: "manual",
      candidateId: "",
      touched: true,
    });
  };
  const applyPosAddressCandidate = (candidate: AddressCandidate) => {
    setPosAddressState({
      key: posAddressContextKey,
      value: addressPickerValueFromParsed(candidate),
      source: "message",
      candidateId: candidate.id,
      touched: true,
    });
    setShowAddressSuggest(false);
  };

  useEffect(() => {
    setShowAddressSuggest(false);
  }, [activeConv?.id]);

  // ---- Đơn hàng của khách (kiểu Pancake): tất cả đơn của khách đó, mới
  // nhất trước. Khớp theo customerId trước (đơn tạo từ hội thoại/POS lưu
  // đúng customerId của hội thoại); đơn tạo tay ở tab Đơn hàng có
  // customerId dạng cust_* nên khớp thêm theo SĐT.
  const customerOrders = useMemo(() => {
    if (!customer) return [];
    const cid = customer.id;
    const phone = normPhone(customer.phone);
    const list = (orders || []).filter((o) => {
      if (cid && o.customerId && o.customerId === cid) return true;
      const op = normPhone(o.customerPhone);
      if (phone && op && phone === op) return true;
      return false;
    });
    return list.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
  }, [orders, customer]);

  // Chi tai don cua khach dang mo (q=SĐT/ten, pagination server), khong
  // tai toan bo don hang khi mo Hop thu. Moi khach tai 1 lan/phien.
  const customerFetchKey = customer?.phone || customer?.name || "";
  useEffect(() => {
    if (!customerFetchKey) return;
    if (ordersFetchedRef.current === customerFetchKey) return;
    ordersFetchedRef.current = customerFetchKey;
    setOrdersLoading(true);
    fetchOrdersPage(
      { page: 1, pageSize: 50, q: customerFetchKey },
      { mergeOnly: true }
    ).finally(() => setOrdersLoading(false));
  }, [customerFetchKey, fetchOrdersPage]);

  // Tra hành trình SPX cho 1 đơn (y hệt tab Đơn hàng; route track bắt buộc
  // có orderId để tìm đơn + lưu spxStatusText mới vào DB).
  const fetchOrderJourney = useCallback(async (order: Order, force?: boolean) => {
    const trackingNo = (order.carrierTrackingCode || "").trim();
    if (!trackingNo) return;
    const key = `${order.id}:${trackingNo}`;
    if (!force && journeyFetchedIdsRef.current.has(key)) return;
    if (journeyFetchingRef.current.has(order.id)) return;
    journeyFetchingRef.current.add(order.id);
    journeyFetchedIdsRef.current.add(key);
    setJourneyLoadingIds((m) => ({ ...m, [order.id]: true }));
    try {
      const res = await fetch("/api/spx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "track", orderId: order.id, trackingNo }),
      });
      const j = await res.json();
      if (!j.success) throw new Error(j.error || "SPX báo lỗi");
      const events = normalizeJourneyEvents(j.data);
      if (events.length === 0) {
        setJourneyByOrder((m) => ({
          ...m,
          [order.id]: { latest: { desc: "", time: "" }, events: [], fetchedAt: Date.now(), error: "SPX chưa trả mốc hành trình" },
        }));
        return;
      }
      setJourneyByOrder((m) => ({
        ...m,
        [order.id]: { latest: events[0], events, fetchedAt: Date.now() },
      }));
    } catch (err: any) {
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

  // Tự tra hành trình khi mở hội thoại của khách có đơn SPX đang vận
  // chuyển/đã giao (mỗi đơn 1 lần; gọi nối tiếp, cách 500ms để khỏi dồn
  // dập SPX; tối đa 5 đơn/lượt mở). Đổi mã vận đơn thì tra lại (key theo
  // mã vận đơn nên đơn vừa đẩy xong sẽ được tra ngay).
  useEffect(() => {
    if (!AUTO_SYNC_ENABLED) return;
    const targets = customerOrders
      .filter((o) => (o.carrierTrackingCode || "").trim())
      .filter(
        (o) =>
          (o.carrierProvider || "").toUpperCase() === "SPX" ||
          (o.carrierTrackingCode || "").trim().toUpperCase().startsWith("SPX")
      )
      .filter((o) => JOURNEY_TRACKABLE_STATUSES.includes(o.status as any))
      .filter((o) => !journeyFetchedIdsRef.current.has(`${o.id}:${(o.carrierTrackingCode || "").trim()}`))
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
  }, [customerOrders, fetchOrderJourney]);

  const handleCopyTrackingCode = async (orderId: string, tracking: string) => {
    const code = (tracking || "").trim();
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedTrackingId(orderId);
      setTimeout(() => setCopiedTrackingId((cur) => (cur === orderId ? null : cur)), 2000);
    } catch {
      // Clipboard bị chặn: không báo lỗi, người dùng vẫn thấy mã để chép tay.
    }
  };

  // Đóng modal chi tiết đơn thì tải lại đơn để cột phải cập nhật trạng
  // thái/mã vận đơn mới (vd vừa đẩy đơn xong trong modal).
  const handleCloseViewingOrder = useCallback(() => {
    setViewingOrder(null);
    void fetchOrdersPage(
      { page: 1, pageSize: 50, q: customer?.phone || customer?.name },
      { mergeOnly: true }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchOrdersPage]);

  const profileSearchUrl = getFacebookProfileOrSearchUrl(
    customer?.fbProfileUrl || activeConv?.customerFbProfileUrl,
    customer?.name
  );

  if (!activeConv || !customer) {
    return (
      <div className="hidden md:flex w-[30%] min-w-[320px] max-w-[380px] h-full bg-white items-center justify-center text-[13px] text-[#86868B]">
        Chưa chọn khách hàng
      </div>
    );
  }

  const subtotal = draftOrder.items.reduce((acc, item) => acc + item.totalPrice, 0);
  const effectiveShipping = draftOrder.isFreeShipping ? 0 : draftOrder.shippingFee;
  const totalAmount = Math.max(
    0,
    subtotal + effectiveShipping + (draftOrder.surcharge || 0) - draftOrder.discount
  );
  const paymentSummary = getOrderPaymentSummary({
    totalAmount,
    transferAmount:
      draftOrder.transferAmount > 0
        ? draftOrder.transferAmount
        : draftOrder.isPaid || draftOrder.paymentMethod === "BANK_TRANSFER"
          ? totalAmount
          : 0,
  });
  const codAmount = paymentSummary.remainingCodAmount;

  const handleCreateOrder = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      // Tai lai orders ngay truoc khi quyet dinh: don tu tao co the vua
      // sinh phia server sau khi man hinh da tai danh sach cu. Server
      // cung tu chong trung khi submit, day la lop kiem tra thu hai.
      await fetchOrdersPage(
        { page: 1, pageSize: 50, q: customer.phone || customer.name },
        { mergeOnly: true }
      );
      const freshCustomerOrders = Object.values(useCrmStore.getState().ordersById)
        .filter((o) => {
          if (customer.id && o.customerId === customer.id) return true;
          const phone = normPhone(customer.phone);
          return !!phone && normPhone(o.customerPhone) === phone;
        })
        .sort(
          (a, b) =>
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
      // Khach da co don MOI (thuong la don he thong tu tao khi khach gui
      // SDT, chua co mon): ghi noi dung draft len don do thay vi tao don
      // moi gay trung don o tab Don hang. Chi don NEW moi tinh; don da
      // day van chuyen thi tao moi nhu cu. Khong hien banner "Da tao
      // thanh cong" o nhanh nay de khoi hieu nham la da tao don moi.
      const openOrder = freshCustomerOrders.find((o) => o.status === "NEW");
      if (openOrder) {
        const patch: any = {
          items: draftOrder.items,
          shippingFee: draftOrder.isFreeShipping ? 0 : draftOrder.shippingFee,
          discount: draftOrder.discount,
          surcharge: draftOrder.surcharge || 0,
          transferAmount: paymentSummary.transferAmount,
          isFreeShipping: draftOrder.isFreeShipping,
          isPaid: paymentSummary.isPaid,
        };
        if (draftOrder.carrierProvider) patch.carrierProvider = draftOrder.carrierProvider;
        if (draftOrder.warehouseId) patch.warehouseId = draftOrder.warehouseId;
        // Chỉ lưu draft địa chỉ của đơn; không lấy/ghi hồ sơ khách.
        patch.customerAddress = buildFullAddress(posAddress);
        patch.province = posAddress.province;
        patch.district = posAddress.district;
        patch.ward = posAddress.ward;
        patch.detailAddress = posAddress.detail;
        patch.internalNote =
          sanitizeInternalNote(draftOrder.internalNote) ||
          sanitizeInternalNote(openOrder.internalNote) ||
          "";
        if (draftOrder.printNote) patch.printNote = draftOrder.printNote;
        if (draftOrder.paymentMethod) patch.paymentMethod = draftOrder.paymentMethod;
        const saved = await updateOrderInfo(openOrder.id, patch);
        if (saved) resetDraftOrder();
        // Luu xong khong mo modal chi tiet nua: chi luu roi o lai man
        // hinh POS (anh yeu cau 06/12/2026). Nguoi dung muon xem chi tiet
        // thi bam vao don o danh sach "Don hang cua khach" ben duoi.
        return;
      }
      const order = await submitCreateOrder({
          ...customer,
          province: posAddress.province,
          district: posAddress.district,
          ward: posAddress.ward,
          detailAddress: posAddress.detail,
          fullAddress: buildFullAddress(posAddress),
        });
      if (order) {
        setCreatedOrder(order);
        setCreatedOrderReused(!!(order as any).reusedExistingOrder);
        setCreatedOrderCode(order.code || (order as any).orderCode);
        // Luu xong khong mo modal chi tiet nua: chi hien banner ket qua
        // roi o lai man hinh POS.
        setTimeout(() => {
          setCreatedOrderCode(null);
          setCreatedOrder(null);
          setCreatedOrderReused(false);
        }, 8000);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="hidden md:flex w-[30%] min-w-[320px] max-w-[380px] h-full bg-white flex-col select-none border-l border-[#D2D2D7]">
      {/* Tabs */}
      <div className="h-12 border-b border-[#D2D2D7] flex items-center px-3 bg-white space-x-1 shrink-0">
        <button
          onClick={() => setActiveRightTab("INFO")}
          className={`flex-1 h-9 text-[13px] rounded-lg active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer font-medium border ${
            activeRightTab === "INFO"
              ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
              : "text-[#515154] hover:bg-white border-transparent"
          }`}
        >
          Thông tin khách
        </button>
        <button
          onClick={() => setActiveRightTab("ORDER")}
          className={`flex-1 h-9 text-[13px] rounded-lg active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer font-medium border ${
            activeRightTab === "ORDER"
              ? "bg-[#F5F5F7] text-[#1D1D1F] border-[#D2D2D7] font-medium"
              : "text-[#515154] hover:bg-white border-transparent"
          }`}
        >
          Tạo đơn POS {draftOrder.items.length > 0 && `(${draftOrder.items.length})`}
        </button>
      </div>

      {createdOrderCode && (
        <div
          onClick={() => createdOrder && setViewingOrder(createdOrder)}
          className="p-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[13px] font-medium text-center cursor-pointer flex items-center justify-center space-x-1.5 transition-colors"
          title="Bấm để mở và sửa toàn bộ thông tin chi tiết đơn hàng chuẩn Pancake"
        >
          <span>
            {createdOrderReused
              ? `Đã cập nhật đơn có sẵn: #${createdOrderCode} (Bấm xem chi tiết)`
              : `Đã tạo thành công đơn: #${createdOrderCode} (Bấm xem chi tiết)`}
          </span>
          <ExternalLink className="w-4 h-4" />
        </div>
      )}

      {/* Content */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {activeRightTab === "INFO" ? (
          /* TAB 1: THÔNG TIN KHÁCH */
          <div className="space-y-3.5 text-[13px]">
            {/* Customer Avatar & Profile Link Card */}
            <div className="p-3 bg-[#F5F5F7] border border-[#D2D2D7]/80 rounded-[18px] flex items-center space-x-3">
              <CustomerAvatar
                name={customer.name}
                avatar={customer.avatar}
                customerId={customer.id}
                fbProfileUrl={profileSearchUrl}
                channelId={activeConv?.channelId}
                sizeClassName="w-12 h-12"
                iconSizeClassName="w-3.5 h-3.5"
                showBadge={true}
                clickable={true}
              />
              <div className="min-w-0 flex-1 leading-tight">
                <h4 className="font-medium text-[#1D1D1F] truncate text-[13px]">
                  {customer.name}
                </h4>
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-[#6E6E73] block mb-1">Tên khách hàng</label>
              <input
                type="text"
                value={customer.name}
                onChange={(e) => updateCustomer(customer.id, { name: e.target.value })}
                className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg text-xs bg-[#F5F5F7] focus:bg-white focus:outline-hidden focus:border-zinc-400 text-[#1D1D1F] transition-colors"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-[#6E6E73] block mb-1">Số điện thoại</label>
              <input
                type="text"
                value={customer.phone}
                onChange={(e) => updateCustomer(customer.id, { phone: e.target.value })}
                placeholder="Nhập số điện thoại..."
                className="w-full h-10 px-3 border border-[#D2D2D7] rounded-lg text-xs bg-[#F5F5F7] focus:bg-white focus:outline-hidden focus:border-zinc-400 text-[#1D1D1F] tabular-nums transition-colors"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-[#6E6E73] block mb-1">Địa chỉ giao hàng</label>
              <textarea
                rows={2}
                value={customer.fullAddress || customer.detailAddress}
                onChange={(e) =>
                  updateCustomer(customer.id, {
                    fullAddress: e.target.value,
                    detailAddress: e.target.value,
                  })
                }
                placeholder="Số nhà, đường, phường xã, quận huyện, tỉnh..."
                className="w-full px-3 py-2.5 border border-[#D2D2D7] rounded-lg text-xs bg-[#F5F5F7] focus:bg-white focus:outline-hidden focus:border-zinc-400 text-[#1D1D1F] transition-colors"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#6E6E73]">Ghi chú khách hàng</label>
                {notesSavedTick && (
                  <span className="text-[10px] text-emerald-600">Đã lưu ✓</span>
                )}
              </div>
              <textarea
                rows={2}
                value={notesDraft}
                onChange={(e) => {
                  const v = e.target.value;
                  setNotesDraft(v);
                  setNotesSavedTick(false);
                  if (notesTimerRef.current) clearTimeout(notesTimerRef.current);
                  notesTimerRef.current = setTimeout(() => saveCustomerNotes(v), 700);
                }}
                onBlur={() => {
                  if (notesTimerRef.current) {
                    clearTimeout(notesTimerRef.current);
                    notesTimerRef.current = null;
                  }
                  saveCustomerNotes(notesDraft);
                }}
                placeholder="Sở thích, lưu ý giao hàng..."
                className="w-full px-3 py-2.5 border border-[#D2D2D7] rounded-lg text-xs bg-[#F5F5F7] focus:bg-white focus:outline-hidden focus:border-zinc-400 text-[#1D1D1F] transition-colors"
              />
            </div>

            {/* Đơn hàng của khách (kiểu Pancake): tất cả đơn, mới nhất trước,
                kèm hành trình SPX để theo dõi ngay trong cuộc trò chuyện.
                Bấm vào 1 đơn thì mở chi tiết đơn để xem/sửa/đẩy/in. */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#6E6E73]">
                  Đơn hàng của khách ({customerOrders.length})
                </label>
                {customerOrders.length > 0 && (
                  <Link href="/orders" className="text-xs text-[#0071E3] font-medium">
                    Xem tất cả
                  </Link>
                )}
              </div>
              {ordersLoading && customerOrders.length === 0 ? (
                <div className="p-3 bg-[#F5F5F7] border border-[#D2D2D7]/80 rounded-[18px] text-center text-xs text-[#86868B]">
                  Đang tải đơn hàng...
                </div>
              ) : customerOrders.length === 0 ? (
                <div className="p-3 bg-[#F5F5F7] border border-[#D2D2D7]/80 rounded-[18px] text-center text-xs text-[#86868B]">
                  Khách chưa có đơn hàng nào
                </div>
              ) : (
                <div className="space-y-2">
                  {customerOrders.map((o) => {
                    const orderCode = o.code || (o as any).orderCode || o.id;
                    const itemsText = (o.items || [])
                      .map((it) => `${baseProductName(it.productName)} ×${it.quantity}`)
                      .join(", ");
                    const tracking = (o.carrierTrackingCode || "").trim();
                    const isSpx = (o.carrierProvider || "").toUpperCase() === "SPX" || tracking.toUpperCase().startsWith("SPX");
                    const journeyInfo = journeyByOrder[o.id];
                    const journeyLatest =
                      journeyInfo && journeyInfo.events.length > 0 ? journeyInfo.latest : null;
                    const journeyTooltip = journeyLatest
                      ? [`Mã vận đơn: ${tracking}`, ...journeyInfo.events.map((e) => `${formatJourneyTime(e.time)} — ${e.desc}`)].join("\n")
                      : tracking
                        ? `${tracking}${o.spxStatusText ? ` — ${o.spxStatusText}` : ""}`
                        : "Chưa đẩy ĐVVC";
                    return (
                      <div
                        key={o.id}
                        onClick={() => setViewingOrder(o)}
                        className="p-3 bg-[#F5F5F7] border border-[#D2D2D7]/80 rounded-[18px] cursor-pointer hover:bg-[#F5F5F7]/60 space-y-1.5"
                        title="Bấm để mở chi tiết đơn hàng"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#1D1D1F] text-[13px]">#{orderCode}</span>
                          <span className="text-xs px-2 py-0.5 rounded-full bg-white border border-[#D2D2D7] text-[#424245] shrink-0">
                            {ORDER_STATUS_LABELS[o.status] || o.status}
                          </span>
                        </div>
                        <div className="text-xs text-[#6E6E73]">
                          {formatOrderDate(o.createdAt)}
                          {itemsText ? ` · ${itemsText}` : ""}
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[#6E6E73]">Tổng tiền</span>
                          <span className="font-medium text-[#1D1D1F] tabular-nums">
                            {(o.totalAmount ?? 0).toLocaleString("vi-VN")}₫
                          </span>
                        </div>
                        {tracking ? (
                          <div className="pt-1 border-t border-[#D2D2D7]/60 space-y-1">
                            <div className="flex items-center gap-1.5 text-xs">
                              <Truck className="w-3.5 h-3.5 text-[#0071E3] shrink-0" />
                              <span className="font-medium text-[#1D1D1F] truncate tabular-nums" title={tracking}>
                                {tracking}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCopyTrackingCode(o.id, tracking);
                                }}
                                className="ml-auto shrink-0 w-6 h-6 flex items-center justify-center text-[#86868B] hover:text-[#1D1D1F] cursor-pointer"
                                title="Sao chép mã vận đơn"
                              >
                                {copiedTrackingId === o.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                            <div className="flex items-start gap-1.5 text-xs text-[#424245]" title={journeyTooltip}>
                              <Package className="w-3.5 h-3.5 text-[#6E6E73] shrink-0 mt-0.5" />
                              {journeyLatest ? (
                                <>
                                  <span className="flex-1 min-w-0">
                                    <span className="font-medium text-[#1D1D1F]">{journeyLatest.desc}</span>
                                    <span className="text-[#6E6E73]"> · {formatJourneyTime(journeyLatest.time)}</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      fetchOrderJourney(o, true);
                                    }}
                                    className="shrink-0 w-6 h-6 flex items-center justify-center text-[#86868B] hover:text-[#1D1D1F] cursor-pointer"
                                    title="Tải lại hành trình"
                                  >
                                    <RefreshCw className={`w-3.5 h-3.5 ${journeyLoadingIds[o.id] ? "animate-spin" : ""}`} />
                                  </button>
                                </>
                              ) : journeyLoadingIds[o.id] ? (
                                <span className="text-[#6E6E73]">Đang tra hành trình...</span>
                              ) : journeyInfo?.error ? (
                                <>
                                  <span className="flex-1 min-w-0 text-[#6E6E73]">{journeyInfo.error}</span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      fetchOrderJourney(o, true);
                                    }}
                                    className="shrink-0 w-6 h-6 flex items-center justify-center text-[#86868B] hover:text-[#1D1D1F] cursor-pointer"
                                    title="Thử lại"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              ) : (
                                <span className="text-[#6E6E73]">
                                  {o.spxStatusText || (isSpx ? "Đang chờ cập nhật hành trình" : "Chưa đẩy ĐVVC")}
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="pt-1 border-t border-[#D2D2D7]/60 text-xs text-[#6E6E73]">
                            {o.carrierProvider
                              ? `Đơn vị vận chuyển: ${CARRIER_SHORT_LABEL[o.carrierProvider] || o.carrierProvider} — chưa có mã vận đơn`
                              : "Chưa đẩy ĐVVC"}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              onClick={() => setActiveRightTab("ORDER")}
              className="w-full h-9 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white rounded-full text-[13px] font-medium cursor-pointer transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            >
              Chuyển sang Tạo đơn hàng
            </button>
          </div>
        ) : (
          /* TAB 2: TẠO ĐƠN HÀNG */
          <div className="space-y-3 text-[13px]">
            {/* Customer Box in POS: Direct editing + Click to open detailed modal */}
            <div className="p-3 bg-[#F5F5F7] border border-[#D2D2D7] rounded-[18px] space-y-2.5 text-[13px]">
              <div className="flex items-center justify-between">
                <div
                  onClick={openCustomerModal}
                  className="flex items-center space-x-2 cursor-pointer group"
                  title="Nhấn vào để mở bảng sửa chi tiết thông tin khách hàng"
                >
                  <CustomerAvatar
                    name={customer.name}
                    avatar={customer.avatar}
                    customerId={customer.id}
                    fbProfileUrl={profileSearchUrl}
                    channelId={activeConv?.channelId}
                    sizeClassName="w-8 h-8"
                    iconSizeClassName="w-2.5 h-2.5"
                    showBadge={true}
                    clickable={false}
                  />
                  <div className="min-w-0">
                    <span className="text-[13px] font-medium text-[#1D1D1F] group-hover:text-[#424245] transition-colors truncate max-w-[150px] block">
                      {customer.name}
                    </span>
                    <span className="text-xs text-[#6E6E73]">Bấm để mở chi tiết</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={openCustomerModal}
                  className="h-9 px-3.5 bg-white hover:bg-white border border-[#D2D2D7] rounded-full text-[13px] font-medium text-[#424245] cursor-pointer transition-colors shadow-none"
                >
                  Chi tiết
                </button>
              </div>

              {/* Direct editable inputs for Name, Phone, and Address in POS */}
              <div className="space-y-1.5 pt-1.5 border-t border-[#D2D2D7]/80">
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="text-xs font-medium text-[#6E6E73] block mb-0.5">Tên khách</label>
                    <input
                      type="text"
                      value={customer.name}
                      onChange={(e) => updateCustomer(customer.id, { name: e.target.value })}
                      placeholder="Tên khách hàng..."
                      className="w-full px-3 h-10 bg-white border border-[#D2D2D7] rounded-md text-[13px] font-normal text-[#1D1D1F] focus:outline-hidden focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-[#6E6E73] block mb-0.5">Số điện thoại</label>
                    <input
                      type="text"
                      value={customer.phone}
                      onChange={(e) => updateCustomer(customer.id, { phone: e.target.value })}
                      placeholder="Số điện thoại..."
                      className="w-full px-3 h-10 bg-white border border-[#D2D2D7] rounded-md text-[13px] font-normal text-[#1D1D1F] tabular-nums focus:outline-hidden focus:border-blue-500"
                    />
                  </div>
                </div>
                <div className="relative">
                  <label className="text-xs font-medium text-[#6E6E73] block mb-0.5">
                    Địa chỉ giao hàng
                    {detectedAddresses.length > 0 && (
                      <span className="text-[#0071E3] font-normal">
                        {" "}· {detectedAddresses.length} địa chỉ từ tin nhắn
                      </span>
                    )}
                  </label>
                  <div className="mb-1.5 text-xs text-[#6E6E73]">
                    {posAddressSource === "message" && posSelectedCandidate
                      ? `Đã tự nhận địa chỉ khách gửi${posSelectedCandidate.sentAt ? ` · ${formatAddressCandidateTime(posSelectedCandidate.sentAt)}` : ""}. Bấm vào địa chỉ để chọn địa chỉ khác.`
                      : posAddressSource === "order"
                        ? "Đang giữ địa chỉ đã lưu trên đơn NEW. Bấm vào địa chỉ để xem/chọn địa chỉ khách gửi."
                        : posAddressSource === "profile"
                          ? "Chưa nhận diện được địa chỉ trong tin nhắn — đang dùng địa chỉ hồ sơ."
                          : posAddressSource === "manual"
                            ? "Đã sửa tay địa chỉ của đơn này."
                            : "Bấm vào địa chỉ để nhận diện địa chỉ khách đã gửi."}
                    {posHasNewerCandidate && posAddressSource === "order"
                      ? " Khách có địa chỉ gửi mới hơn trong gợi ý."
                      : ""}
                  </div>
                  <AddressPicker
                    key={`${hasAddressPickerValue(posSavedOrderAddress) ? "edit" : "create"}-${activeConv.id}-${customer.id}-${posOpenNewOrder?.id || "new"}`}
                    value={posAddress}
                    onChange={handlePosAddressChange}
                    onPasteFocus={() => setShowAddressSuggest(true)}
                    onAddressFocus={() => setShowAddressSuggest(true)}
                    onAdminPickerOpen={() => setShowAddressSuggest(false)}
                  />
                  {showAddressSuggest && (
                    <div className="mt-2">
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-[#6E6E73]">
                        <span>Địa chỉ khách đã gửi</span>
                        <button
                          type="button"
                          onClick={() => setShowAddressSuggest(false)}
                          className="font-medium text-[#0071E3]"
                        >
                          Đóng gợi ý
                        </button>
                      </div>
                      <AddressCandidateList
                        candidates={detectedAddresses}
                        selectedFullText={buildFullAddress(posAddress)}
                        selectedCandidateId={posAddressState.candidateId}
                        onSelect={applyPosAddressCandidate}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Warehouse select */}
            <div>
              <label className="text-xs font-medium text-[#6E6E73] block mb-1">Kho xuất hàng</label>
              <select
                value={draftOrder.warehouseId}
                onChange={(e) => setDraftField("warehouseId", e.target.value)}
                className="w-full h-9 px-3 border border-[#D2D2D7] rounded-lg text-[13px] bg-white text-[#1D1D1F] outline-hidden"
              >
                {warehouses.length === 0 ? (
                  <option value="">Chưa có kho hàng</option>
                ) : (
                  warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} — {w.code}{w.isDefault ? " (Mặc định)" : ""}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Product Search & Select */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[#6E6E73]">Chọn sản phẩm</label>
                <Link
                  href="/products"
                  className="text-xs text-[#424245] hover:text-[#1D1D1F] font-medium"
                >
                  + Thêm sản phẩm
                </Link>
              </div>

              {products.length === 0 ? (
                <div className="p-3 bg-[#F5F5F7] border border-[#D2D2D7] rounded-lg text-center space-y-1.5">
                  <p className="text-xs font-medium text-[#6E6E73]">Chưa có sản phẩm nào trong kho</p>
                  <Link
                    href="/products"
                    className="inline-flex items-center h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white rounded-lg text-[13px] font-medium"
                  >
                    Tạo sản phẩm đầu tiên
                  </Link>
                </div>
              ) : (
                <>
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    onKeyDown={handleSearchKeyDown}
                    placeholder="Nhập mã SKU (VD: BH-100G) rồi nhấn Enter..."
                    className="w-full h-9 px-3 border border-[#D2D2D7] rounded-lg text-[13px] bg-[#F5F5F7] focus:bg-white focus:border-zinc-400 outline-hidden font-normal transition-colors"
                  />
                  {productSearch && (
                    <div className="max-h-56 overflow-y-auto border border-[#D2D2D7] rounded-lg bg-white divide-y divide-[#E8E8ED] shadow-none">
                      {matchingItems.length === 0 ? (
                        <p className="p-3 text-[#86868B] text-center text-xs">
                          Không tìm thấy mẫu mã &quot;{productSearch}&quot;
                        </p>
                      ) : (
                        matchingItems.map((item, idx) => (
                          <div
                            key={item.key}
                            onClick={() => {
                              addOrderItem(item.product, 1, item.variant);
                              setProductSearch("");
                            }}
                            className={`p-2.5 hover:bg-[#F5F5F7] cursor-pointer flex justify-between items-center transition-colors ${
                              idx === 0 ? "bg-[#F5F5F7]/80" : ""
                            }`}
                          >
                            <div className="min-w-0 pr-2">
                              <p className="font-medium text-[#1D1D1F] text-xs truncate">
                                {item.displayName}
                              </p>
                              <div className="flex items-center space-x-2 mt-0.5 text-xs text-[#6E6E73]">
                                <span className="bg-[#F5F5F7] px-1 py-0.2 rounded text-[#424245] tabular-nums">
                                  {item.sku}
                                </span>
                                {item.stock !== undefined && (
                                  <span>Tồn: <span className="font-medium text-[#424245] tabular-nums">{item.stock}</span></span>
                                )}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="font-medium text-[#1D1D1F] text-[13px] tabular-nums block">
                                {Number(item.price).toLocaleString("vi-VN")}₫
                              </span>
                              {idx === 0 && (
                                <span className="text-[11px] text-[#424245] bg-[#F5F5F7]/60 px-1.5 py-0.5 rounded font-normal">
                                  Enter để chọn
                                </span>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Selected Items Table with Editable Unit Price & Qty */}
            {draftOrder.items.length > 0 && (
              <div className="space-y-1.5 text-[13px] leading-5">
                <div className="flex items-center justify-between">
                  <label className="text-[13px] font-medium text-[#1D1D1F]">
                    Sản phẩm trong đơn ({draftOrder.items.length})
                  </label>
                  <span className="text-xs text-[#424245] font-normal">Bấm vào ô giá để sửa</span>
                </div>
                <div className="border border-[#D2D2D7] rounded-[18px] divide-y divide-[#E8E8ED] overflow-hidden bg-white shadow-none">
                  {draftOrder.items.map((it, idx) => (
                    <div key={it.id} className="p-2.5 space-y-1.5 hover:bg-[#F5F5F7]/50 transition-colors">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-[#1D1D1F] truncate text-xs">
                            {it.productName}
                          </p>
                          {it.sku && (
                            <span className="text-xs text-[#86868B] bg-[#F5F5F7] px-1 py-0.2 rounded mt-0.5 inline-block tabular-nums">
                              Mã: {it.sku}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => removeOrderItem(idx)}
                          className="w-8 h-8 flex items-center justify-center text-[#86868B] hover:text-rose-600 cursor-pointer transition-colors"
                          title="Xóa khỏi đơn"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Row: Editable Unit Price, Quantity, Line Total */}
                      <div className="flex items-center justify-between gap-1 pt-1 border-t border-zinc-100">
                        {/* Editable Unit Price */}
                        <div className="flex items-center space-x-1">
                          <span className="text-xs text-[#86868B] font-normal">Giá:</span>
                          <div className="relative">
                            <input
                              type="number"
                              min="0"
                              step="1000"
                              value={it.unitPrice}
                              onChange={(e) => updateOrderItemPrice(idx, Number(e.target.value) || 0)}
                              className="h-8 w-20 px-1.5 border border-zinc-300 rounded text-[13px] font-medium text-[#1D1D1F] bg-white text-right tabular-nums focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                              title="Bấm vào để chỉnh sửa giá tiền sản phẩm này"
                            />
                          </div>
                          <span className="text-xs text-[#6E6E73] font-normal">₫</span>
                        </div>

                        {/* Quantity Controls */}
                        <div className="flex items-center space-x-1">
                          <button
                            type="button"
                            onClick={() => updateOrderItemQty(idx, it.quantity - 1)}
                            className="w-6 h-6 rounded border border-[#D2D2D7] flex items-center justify-center hover:bg-[#F5F5F7] active:scale-95 transition-all cursor-pointer"
                          >
                            <Minus className="w-3 h-3 text-[#515154]" />
                          </button>
                          <input
                            type="number"
                            min="1"
                            value={it.quantity}
                            onChange={(e) => updateOrderItemQty(idx, Math.max(1, Number(e.target.value) || 1))}
                            className="w-9 h-6 border border-[#D2D2D7] rounded text-center text-[13px] font-medium text-[#1D1D1F] tabular-nums focus:outline-hidden focus:border-blue-500"
                          />
                          <button
                            type="button"
                            onClick={() => updateOrderItemQty(idx, it.quantity + 1)}
                            className="w-6 h-6 rounded border border-[#D2D2D7] flex items-center justify-center hover:bg-[#F5F5F7] active:scale-95 transition-all cursor-pointer"
                          >
                            <Plus className="w-3 h-3 text-[#515154]" />
                          </button>
                        </div>

                        {/* Line Total */}
                        <div className="text-right pl-1">
                          <span className="text-[13px] font-medium text-[#1D1D1F] tabular-nums">
                            {(it.unitPrice * it.quantity).toLocaleString("vi-VN")}₫
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Payment & Calculation */}
            <div className="space-y-1.5 pt-2 border-t border-[#D2D2D7] text-[13px] leading-5">
              <div className="flex justify-between text-[#6E6E73]">
                <span>Tiền hàng:</span>
                <span className="font-medium text-[#1D1D1F] tabular-nums">
                  {subtotal.toLocaleString("vi-VN")}₫
                </span>
              </div>

              <div className="flex justify-between items-center text-[#6E6E73]">
                <span>Phí giao hàng:</span>
                <input
                  type="number"
                  value={draftOrder.shippingFee}
                  onChange={(e) => setDraftField("shippingFee", Number(e.target.value) || 0)}
                  className="w-28 h-9 px-3 text-right border border-[#D2D2D7] rounded-lg text-[13px] bg-[#F5F5F7] tabular-nums font-normal"
                />
              </div>

              <div className="flex justify-between items-center text-[#6E6E73]">
                <span>Giảm giá:</span>
                <input
                  type="number"
                  value={draftOrder.discount}
                  onChange={(e) => setDraftField("discount", Number(e.target.value) || 0)}
                  className="w-28 h-9 px-3 text-right border border-[#D2D2D7] rounded-lg text-[13px] bg-[#F5F5F7] tabular-nums font-normal"
                />
              </div>

            </div>
          </div>
        )}
      </div>

      {activeRightTab === "ORDER" && (
        <div className="flex shrink-0 items-center gap-3 border-t border-[#D2D2D7] bg-white px-3 py-2.5" style={{ paddingBottom: "max(0.625rem, env(safe-area-inset-bottom))" }}>
          <div className="shrink-0 leading-tight">
            <div className="text-[11px] text-[#6E6E73]">{paymentSummary.label}</div>
            <div className="text-[14px] font-semibold tabular-nums text-[#1D1D1F]">{paymentSummary.amount.toLocaleString("vi-VN")}₫</div>
          </div>
          <button
            type="button"
            onClick={handleCreateOrder}
            disabled={isSubmitting || draftOrder.items.length === 0}
            className={`h-10 min-w-0 flex-1 rounded-full text-[13px] font-semibold transition-colors ${draftOrder.items.length > 0 && !isSubmitting ? "bg-[#0071E3] text-white hover:bg-[#0077ED]" : "cursor-not-allowed bg-[#F5F5F7] text-[#86868B]"}`}
          >
            {isSubmitting ? "Đang lưu..." : "Lưu / Tạo đơn"}
          </button>
        </div>
      )}

      {/* Modal Chỉnh Sửa Chi Tiết Thông Tin Khách Hàng */}
      {isCustomerModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-[20px] shadow-none-2xl border border-[#D2D2D7] w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between bg-[#F5F5F7]/70">
              <div className="flex items-center space-x-2">
                <User className="w-4 h-4 text-[#424245]" />
                <h3 className="font-medium text-[13px] text-[#1D1D1F]">
                  Chỉnh sửa thông tin khách hàng
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCustomerModalOpen(false)}
                className="w-9 h-9 flex items-center justify-center text-[#86868B] hover:text-[#515154] rounded-full hover:bg-[#F5F5F7] transition-colors cursor-pointer"
                title="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveCustomerModal} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">
                  Tên khách hàng <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-[#86868B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={modalCustomerName}
                    onChange={(e) => setModalCustomerName(e.target.value)}
                    placeholder="Nhập họ và tên..."
                    className="w-full pl-8 pr-3 h-10 bg-white border border-zinc-300 rounded-lg text-[13px] font-normal text-[#1D1D1F] focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">
                  Số điện thoại <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-[#86868B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={modalCustomerPhone}
                    onChange={(e) => setModalCustomerPhone(e.target.value)}
                    placeholder="Ví dụ: 0987654321..."
                    className="w-full pl-8 pr-3 h-10 bg-white border border-zinc-300 rounded-lg text-[13px] font-medium text-[#1D1D1F] tabular-nums focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={modalCustomerEmail}
                  onChange={(e) => setModalCustomerEmail(e.target.value)}
                  placeholder="vd: khach@email.com"
                  className="w-full px-3 h-10 bg-white border border-zinc-300 rounded-lg text-[13px] text-[#1D1D1F] focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6E6E73] mb-1">
                    Ngày sinh
                  </label>
                  <input
                    type="date"
                    value={modalCustomerDob}
                    onChange={(e) => setModalCustomerDob(e.target.value)}
                    className="w-full px-3 h-10 bg-white border border-zinc-300 rounded-lg text-[13px] text-[#1D1D1F] focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E6E73] mb-1">
                    Giới tính
                  </label>
                  <select
                    value={modalCustomerGender}
                    onChange={(e) => setModalCustomerGender(e.target.value as "Nữ" | "Nam" | "Khác")}
                    className="w-full px-3 h-10 bg-white border border-zinc-300 rounded-lg text-[13px] text-[#1D1D1F] focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="Nữ">Nữ</option>
                    <option value="Nam">Nam</option>
                    <option value="Khác">Khác</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">
                  Địa chỉ nhận hàng đầy đủ
                </label>
                <textarea
                  rows={3}
                  value={modalCustomerAddress}
                  onChange={(e) => setModalCustomerAddress(e.target.value)}
                  placeholder="Số nhà, tên đường, phường/xã, quận/huyện, tỉnh/thành phố..."
                  className="w-full p-2.5 bg-white border border-zinc-300 rounded-lg text-[13px] text-[#1D1D1F] focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-none leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E6E73] mb-1">
                  Ghi chú khách hàng
                </label>
                <textarea
                  rows={2}
                  value={modalCustomerNotes}
                  onChange={(e) => setModalCustomerNotes(e.target.value)}
                  placeholder="Ghi chú về khách (giờ nhận hàng, dặn dò ship...)"
                  className="w-full p-2.5 bg-white border border-zinc-300 rounded-lg text-[13px] text-[#1D1D1F] focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-none"
                />
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setIsCustomerModalOpen(false)}
                  className="h-9 px-4 text-[13px] font-medium text-[#515154] hover:bg-[#F5F5F7] rounded-full cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] active:scale-[0.98] text-white text-[13px] font-medium rounded-full shadow-none cursor-pointer transition-all"
                >
                  Lưu thay đổi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Chỉnh Sửa Chi Tiết Toàn Diện Đơn Hàng Chuẩn Pancake */}
      {viewingOrder && (
        <OrderPancakeDetailModal
          isOpen={!!viewingOrder}
          order={viewingOrder}
          onClose={handleCloseViewingOrder}
          onPrintSpxLabel={(o) => setLabelPrintOrder(o)}
        />
      )}

      {/* Modal In nhan van don SPX theo mau Pancake */}
      <SpxLabelPrintModal
        order={labelPrintOrder}
        onClose={() => setLabelPrintOrder(null)}
      />
    </div>
  );
}
