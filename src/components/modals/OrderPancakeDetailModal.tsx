"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  X,
  Copy,
  ExternalLink,
  History,
  RotateCw,
  Edit2,
  Lock,
  Maximize2,
  Camera,
  Search,
  MoreVertical,
  Calendar,
  Printer,
  Save,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Plus,
  Minus,
  ShoppingBag,
  User,
  Phone,
  Link2,
  Menu,
  MapPin,
  Pencil,
  Store,
  Warehouse,
} from "lucide-react";
import { useCrmStore, canCancelOrder } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import { Order, OrderItem, OrderStatus, CarrierProvider, Product } from "@/types";
import { detectCarrier } from "@/lib/phoneHelpers";
import { isLandiOrder, LANDI_SOURCE_LABEL } from "@/lib/orderSource.js";
import { safeHttpsUrl } from "@/lib/facebookUrlHelper";
import { parseVietnameseAddress } from "@/lib/vietnameseAddressParser";
import { validateOrderForCarrier } from "@/lib/orderShippingValidation";
import {
  AddressPicker,
  AddressCandidateList,
  addressPickerValueFromParsed,
  addressPickerValueFromParts,
  buildFullAddress,
  EMPTY_ADDRESS,
  type AddressPickerValue,
} from "@/components/orders/AddressPicker";
import {
  extractAddressCandidates,
  type AddressCandidate,
} from "@/lib/addressCandidates";
import { CustomerAvatar } from "../conversations/CustomerAvatar";
import {
  getOrderPaymentSummary,
  sanitizeInternalNote,
} from "@/lib/orderPayment";
import { CancelOrderModal } from "../orders/CancelOrderModal";
import { cn, baseProductName } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { Card } from "@/components/ui/card";
import {
  Table,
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
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { HoverDropdownMenu } from "@/components/ui/hover-dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// Mau pill trang thai DAM (nen dac + chu trang) cho chi tiet don mobile kieu Pancake.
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

interface OrderPancakeDetailModalProps {
  isOpen: boolean;
  order: Order | null;
  onClose: () => void;
  onSave?: (updatedOrder: Order) => void;
  // Mo modal in nhan van don SPX (mau Pancake) cho don nay.
  onPrintSpxLabel?: (order: Order) => void;
}

export function OrderPancakeDetailModal({
  isOpen,
  order,
  onClose,
  onSave,
  onPrintSpxLabel,
}: OrderPancakeDetailModalProps) {
  const { products, channels, customers, conversations, messages, selectedConversationId, fetchConversationMessages, updateOrderInfo, updateCustomer } = useCrmStore(
    useShallow((s) => ({ products: s.products, channels: s.channels, customers: s.customers, conversations: s.conversations, messages: s.messages, selectedConversationId: s.selectedConversationId, fetchConversationMessages: s.fetchConversationMessages, updateOrderInfo: s.updateOrderInfo, updateCustomer: s.updateCustomer }))
  );

  // In don = in NHAN VAN DON SPX theo mau Pancake (gom, kho 100mm).
  // Khi mo tu tab Don hang thi onPrintSpxLabel co san; khi mo tu POS
  // (khong co) thi roi ve window.print() nhu cu.
  const handlePrintOrder = () => {
    if (!order) return;
    // Đơn đã hủy/trả: mã vận đơn đã hủy ở SPX, in nhãn cũng vô dụng.
    // Chặn cả phím tắt F4 (đi qua hàm này).
    if (status === "CANCELLED" || status === "RETURNED") {
      showMobileToast("Đơn đã hủy, mã vận đơn đã hủy ở SPX nên không in được nhãn.");
      return;
    }
    if (onPrintSpxLabel) onPrintSpxLabel(order);
    else window.print();
  };

  // Internal Editable State
  const [formCode, setFormCode] = useState("");
  const [assignedSale, setAssignedSale] = useState("Nguyễn");
  const [packingStaff, setPackingStaff] = useState("");
  const [careStaff, setCareStaff] = useState("");
  const [marketer, setMarketer] = useState("");
  const [createdAtStr, setCreatedAtStr] = useState("");

  // Customer State
  const [customerGender, setCustomerGender] = useState<"Nữ" | "Nam" | "Khác">("Nữ");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerDob, setCustomerDob] = useState("");

  // Recipient / Shipping State
  const [receiverName, setReceiverName] = useState("");
  const [receiverPhone, setReceiverPhone] = useState("");
  const [detailAddress, setDetailAddress] = useState("");
  const [provinceDistrictWard, setProvinceDistrictWard] = useState("");
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState("");
  const [showMoreInfo, setShowMoreInfo] = useState(false);
  const [receiverDifferent, setReceiverDifferent] = useState(false);
  const [addressPickerOpen, setAddressPickerOpen] = useState(false);
  const [addressValue, setAddressValue] = useState<AddressPickerValue>(EMPTY_ADDRESS);
  const [addressCandidates, setAddressCandidates] = useState<AddressCandidate[]>([]);
  const [addressCandidatesLoading, setAddressCandidatesLoading] = useState(false);
  const [showAddressCandidates, setShowAddressCandidates] = useState(false);
  const addressTouchedRef = useRef(false);
  const addressCandidatesLoadedForRef = useRef("");

  // Carrier State
  // Hang VC de trong ("") khi don chua day — chi gan khi day don.
  // Truoc day mac dinh "GHN" nen moi lan mo don + luu lai deu gan GHN.
  const [carrierProvider, setCarrierProvider] = useState<CarrierProvider | "">("");
  const [carrierTrackingCode, setCarrierTrackingCode] = useState("");
  const [carrierFee, setCarrierFee] = useState(0);
  const [carrierDimensions, setCarrierDimensions] = useState({ length: 0, width: 0, height: 0 });

  // SPX State
  const [spxBusy, setSpxBusy] = useState<string | null>(null);
  const [spxMessage, setSpxMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [spxTimeline, setSpxTimeline] = useState<any[] | null>(null);
  const [spxStatusText, setSpxStatusText] = useState("");
  const [spxTrackingLink, setSpxTrackingLink] = useState("");
  // Đồng kiểm SPX: đơn mới mặc định BẬT; đơn đã có vận đơn thì hiện đúng
  // lựa chọn đã ghi và khóa lại (không sửa vận đơn đang đi từ giao diện).
  const [spxMutualCheck, setSpxMutualCheck] = useState(true);
  // Giao một phần SPX: đơn chưa có vận đơn mặc định BẬT (anh chốt
  // 26/12/2026); đơn đã có vận đơn hiện đúng lựa chọn đã ghi, không tự
  // đổi, sửa được trước khi bưu tá lấy hàng qua nút cập nhật.
  const [spxPartialDelivery, setSpxPartialDelivery] = useState(true);

  const SPX_STATUS_TEXT: Record<number, string> = {
    1: "Đang chờ xử lý",
    2: "Đang xử lý",
    3: "Đang chờ lấy hàng",
    4: "Đang chờ giao hàng",
    5: "Đang giao hàng",
    6: "Đang chờ giao lại",
    7: "Đã giao hàng",
    8: "Đã hủy",
    9: "Đang chờ hoàn hàng",
    10: "Đã hoàn hàng",
    11: "Đã giao lại",
    12: "Chờ xác nhận hủy",
    13: "Đang chờ lấy lại hàng",
  };

  const handleSpx = async (action: string, extra?: Record<string, any>) => {
    if (!order) return;
    if (
      action === "cancel" &&
      !confirm("Hủy vận đơn SPX này? Đơn SPX sẽ chuyển sang trạng thái đã hủy.")
    )
      return;
    // Gate tao van don: don phai co du SDT + dia chi + san pham; dia chi
    // can tach duoc tinh/quan/phuong + (so nha hoac phuong/xa) — dia chi
    // nong thon muc xa (du tinh/quan/phuong, khong thon/so nha) van du
    // vi SPX tu phan giai bang fuzzy_search.
    if (action === "create") {
      const check = validateOrderForCarrier(order, { strictAddress: true });
      if (!check.ok) {
        setSpxMessage({
          ok: false,
          text:
            `Chưa tạo được vận đơn: đơn thiếu ${check.missingLabels.join(", ")}.` +
            (check.missing.includes("address")
              ? " Địa chỉ cần đủ tỉnh/quận/phường (địa chỉ nông thôn chỉ tới xã vẫn được, cần thêm thôn/số nhà nếu có)."
              : "") +
            " Bổ sung rồi bấm lại.",
        });
        return;
      }
    }
    const partialDeliveryEligible =
      (order.items || []).reduce(
        (sum, item) => sum + (Number(item.quantity) > 0 ? Number(item.quantity) : 0),
        0
      ) > 1;
    const partialDeliveryForAction =
      action === "fee" || action === "create"
        ? spxPartialDelivery && partialDeliveryEligible
        : spxPartialDelivery;
    setSpxBusy(
      action === "fee"
        ? "tính phí"
        : action === "create"
          ? "tạo vận đơn"
          : action === "track"
            ? "tải hành trình"
            : action === "waybill"
              ? "lấy vận đơn"
              : action === "update"
              ? "đồng bộ COD"
              : action === "update-partial"
                ? "cập nhật giao một phần"
                : "hủy vận đơn"
    );
    setSpxMessage(null);
    try {
      const res = await fetch("/api/spx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          orderId: order.id,
          ...(action === "fee" || action === "create" || action === "update"
            ? {
                allowMutualCheck: spxMutualCheck,
                allowPartialDelivery: partialDeliveryForAction,
              }
            : {}),
          ...(action === "update-partial"
            ? { allowPartialDelivery: spxPartialDelivery }
            : {}),
          ...(extra || {}),
        }),
      });
      const j = await res.json();
      if (!j.success) throw new Error([j.error, j.userAction].filter(Boolean).join(" "));
      if (action === "fee") {
        // Ưu tiên estimated_shipping_fee (phí SAU mã giảm — đường cookie
        // trả estimated = phí sau giảm, total = estimated; đường chính thức
        // có total_shipping_fee). Kèm dòng ghi chú mã giảm nếu có.
        const fee = j.data.estimated_shipping_fee ?? j.data.total_shipping_fee ?? j.data.basic_shipping_fee ?? 0;
        setCarrierFee(Number(fee) || 0);
        const voucherNote =
          Number(j.data.voucher_discount || 0) > 0
            ? ` (đã áp mã giảm SPX ${Number(j.data.voucher_discount).toLocaleString("vi-VN")}đ)`
            : "";
        const mutualFeeNote =
          typeof j.data.mutualCheckFee === "number"
            ? ` Phí đồng kiểm SPX trả về: ${Number(j.data.mutualCheckFee).toLocaleString("vi-VN")}đ.`
            : "";
        const actualPartialDelivery =
          typeof j.data.allowPartialDelivery === "boolean"
            ? j.data.allowPartialDelivery
            : partialDeliveryForAction;
        setSpxPartialDelivery(actualPartialDelivery);
        setSpxMessage({
          ok: true,
          text: `Phí SPX ước tính: ${Number(fee || 0).toLocaleString("vi-VN")}đ (chưa tạo vận đơn)${voucherNote}. Đồng kiểm sẽ gửi yêu cầu: ${spxMutualCheck ? "BẬT — cho khách xem hàng, không cho thử" : "TẮT"}. Giao một phần: ${actualPartialDelivery ? "BẬT — khách nhận một phần, phần còn lại hoàn về" : "TẮT"}.${j.data.partialDeliveryNote ? ` ${j.data.partialDeliveryNote}` : ""}${mutualFeeNote}${typeof j.data.partialDeliveryFee === "number" ? ` Phí giao một phần SPX trả về: ${Number(j.data.partialDeliveryFee).toLocaleString("vi-VN")}đ.` : ""}`,
        });
      } else if (action === "create") {
        const trackingNo = j.data.tracking_no || j.data.trackingNo || "";
        setCarrierTrackingCode(trackingNo);
        const fee = j.data.fee ?? j.data.estimated_shipping_fee ?? j.data.basic_shipping_fee ?? 0;
        setCarrierFee(Number(fee) || 0);
        setSpxStatusText("Đang chờ lấy hàng");
        setSpxTrackingLink(j.data.tracking_link || j.data.trackingLink || "");
        const voucherNoteCreate =
          Number(j.data.voucher_discount || 0) > 0
            ? ` Đã áp mã giảm SPX ${Number(j.data.voucher_discount).toLocaleString("vi-VN")}đ, phí thực thu ${Number(fee || 0).toLocaleString("vi-VN")}đ.`
            : "";
        const mutualFeeNoteCreate =
          typeof j.data.mutualCheckFee === "number"
            ? ` Phí đồng kiểm SPX trả về: ${Number(j.data.mutualCheckFee).toLocaleString("vi-VN")}đ.`
            : "";
        const actualPartialDelivery =
          typeof j.data.allowPartialDelivery === "boolean"
            ? j.data.allowPartialDelivery
            : partialDeliveryForAction;
        setSpxPartialDelivery(actualPartialDelivery);
        setSpxMessage({
          ok: true,
          text: `Đã tạo vận đơn SPX: ${trackingNo}. Đồng kiểm đã gửi yêu cầu: ${spxMutualCheck ? "BẬT — cho khách xem hàng, không cho thử" : "TẮT — khách không xem hàng trước khi nhận"}. Giao một phần: ${actualPartialDelivery ? "BẬT — khách nhận một phần, phần còn lại hoàn về; bưu tá gọi xác nhận, anh điều chỉnh COD trong 5 phút" : "TẮT"}.${j.data.partialDeliveryNote ? ` ${j.data.partialDeliveryNote}` : ""}${mutualFeeNoteCreate} Giờ lấy hàng mặc định 10:00 sáng hôm sau.${voucherNoteCreate}${j.data.verifyMismatch ? ` ${j.data.verifyMismatch}` : ""}`,
        });
        await updateOrderInfo(order.id, {
          carrierProvider: "SPX",
          carrierTrackingCode: trackingNo,
          carrierFee: Number(fee) || 0,
          spxTrackingLink: j.data.tracking_link || j.data.trackingLink || "",
          spxStatus: 3,
          spxStatusText: "Đang chờ lấy hàng",
          spxMutualCheck,
          ...(typeof j.data.mutualCheckFee === "number"
            ? { spxMutualCheckFee: j.data.mutualCheckFee }
            : {}),
          spxPartialDelivery: actualPartialDelivery,
          ...(typeof j.data.partialDeliveryFee === "number"
            ? { spxPartialDeliveryFee: j.data.partialDeliveryFee }
            : {}),
        } as Partial<Order>);
      } else if (action === "track") {
        setSpxTimeline(Array.isArray(j.data.tracking_info) ? j.data.tracking_info : []);
        if (typeof j.data.order_status === "number") {
          const txt = SPX_STATUS_TEXT[j.data.order_status] || `Trạng thái ${j.data.order_status}`;
          setSpxStatusText(txt);
          await updateOrderInfo(order.id, {
            spxStatus: j.data.order_status,
            spxStatusText: txt,
          } as Partial<Order>);
        }
        setSpxMessage({ ok: true, text: "Đã tải hành trình mới nhất từ SPX." });
      } else if (action === "waybill") {
        const safeWaybillUrl = safeHttpsUrl(j.data.waybill_url);
        if (safeWaybillUrl) {
          window.open(safeWaybillUrl, "_blank", "noopener,noreferrer");
          setSpxMessage({
            ok: true,
            text: "Đã mở vận đơn SPX (link hết hạn sau 7 ngày, mở tối đa 3 lần).",
          });
        } else {
          throw new Error("SPX không trả về link vận đơn.");
        }
      } else if (action === "cancel") {
        setSpxStatusText("Đã hủy");
        setSpxMessage({ ok: true, text: "Đã hủy vận đơn SPX." });
        await updateOrderInfo(order.id, {
          spxStatus: 8,
          spxStatusText: "Đã hủy",
        } as Partial<Order>);
      } else if (action === "update-partial") {
        setSpxMessage({
          ok: true,
          text: spxPartialDelivery
            ? "Đã bật Giao một phần trên SPX: khách nhận một phần, phần còn lại hoàn về. Bưu tá sẽ gọi xác nhận, anh điều chỉnh COD trong 5 phút sau cuộc gọi."
            : "Đã tắt Giao một phần trên SPX: khách nhận toàn bộ hoặc từ chối cả đơn.",
        });
        await updateOrderInfo(order.id, {
          spxPartialDelivery,
          ...(typeof j.data?.partialDeliveryFee === "number"
            ? { spxPartialDeliveryFee: j.data.partialDeliveryFee }
            : {}),
        } as Partial<Order>);
      } else if (action === "update") {
        setSpxMessage({
          ok: true,
          text: `Đã đồng bộ COD ${codAmount.toLocaleString("vi-VN")}đ sang SPX. Nhớ in lại vận đơn.`,
        });
        await updateOrderInfo(order.id, {
          codAmount,
        } as Partial<Order>);
      }
    } catch (e: any) {
      setSpxMessage({ ok: false, text: e.message || "Gọi SPX thất bại" });
    } finally {
      setSpxBusy(null);
    }
  };

  // Items State
  const [items, setItems] = useState<OrderItem[]>([]);
  const [productSearch, setProductSearch] = useState("");
  const productSearchRef = useRef<HTMLInputElement>(null);
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [productTab, setProductTab] = useState<"PRODUCT" | "COMBO">("PRODUCT");

  // Financials State
  const [isFreeShipping, setIsFreeShipping] = useState(false);
  const [onlyChargeReturnFee, setOnlyChargeReturnFee] = useState(false);
  const [discount, setDiscount] = useState(0);
  const [shippingFee, setShippingFee] = useState(0);
  const [surcharge, setSurcharge] = useState(0);
  const [transferAmount, setTransferAmount] = useState(0);

  // Notes State
  const [noteTab, setNoteTab] = useState<"INTERNAL" | "PRINT" | "CHAT">("INTERNAL");
  const [internalNote, setInternalNote] = useState("");
  const [printNote, setPrintNote] = useState("");
  const [chatNote, setChatNote] = useState("");

  // Bottom Status
  const [status, setStatus] = useState<OrderStatus>("NEW");
  const [isPrinted, setIsPrinted] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);

  // ---------- Trang thai rieng cho giao dien mobile kieu Pancake ----------
  const [mobileTab, setMobileTab] = useState<"PRODUCT" | "CUSTOMER" | "PAYMENT">("PRODUCT");
  const [mobileAddrOpen, setMobileAddrOpen] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const [mobileProductPickerOpen, setMobileProductPickerOpen] = useState(false);
  const [mobileShipEditOpen, setMobileShipEditOpen] = useState(false);
  const [mobilePayEditOpen, setMobilePayEditOpen] = useState(false);
  const [mobileToast, setMobileToast] = useState<string | null>(null);
  const mobileToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showMobileToast = (msg: string) => {
    setMobileToast(msg);
    if (mobileToastTimer.current) clearTimeout(mobileToastTimer.current);
    mobileToastTimer.current = setTimeout(() => setMobileToast(null), 2500);
  };
  // Form "Them dia chi moi" (ghi tam, chi ghi vao state don khi bam Xong).
  const [addrName, setAddrName] = useState("");
  const [addrPhone, setAddrPhone] = useState("");
  const [mobileReceiverDifferent, setMobileReceiverDifferent] = useState(false);
  const [mobileAddressValue, setMobileAddressValue] =
    useState<AddressPickerValue>(EMPTY_ADDRESS);

  // Chi nap lai form khi mo modal hoac doi sang don khac. Object don
  // moi cung id (store cap nhat/poll) khong duoc xoa phan dang sua.
  const syncedOrderKeyRef = useRef("");
  useEffect(() => {
    if (!isOpen) {
      syncedOrderKeyRef.current = "";
      return;
    }
    if (!order) return;
    if (syncedOrderKeyRef.current === order.id) return;
    syncedOrderKeyRef.current = order.id;
    setFormCode(order.code || order.orderCode || `#${order.id.slice(-4)}`);
    setAssignedSale(order.assignedSale || "Nguyễn");
    setPackingStaff(order.packingStaff || "");
    setCareStaff(order.careStaff || "");
    setMarketer(order.marketer || "");
    setCreatedAtStr(
      order.createdAt
        ? new Date(order.createdAt).toLocaleString("vi-VN", {
            hour: "2-digit",
            minute: "2-digit",
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
          })
        : "20:46 27/10/2026"
    );

    setCustomerGender(order.customerGender === "MALE" ? "Nam" : "Nữ");
    setCustomerName(order.customerName || "");
    setCustomerPhone(order.customerPhone || "");
    setCustomerEmail(order.customerEmail || "");
    setCustomerDob(order.customerDob || "");

    const initialReceiverName = order.receiverName || order.customerName || "";
    const initialReceiverPhone = order.receiverPhone || order.customerPhone || "";
    setReceiverName(initialReceiverName);
    setReceiverPhone(initialReceiverPhone);
    setReceiverDifferent(
      initialReceiverName.trim().toLowerCase() !== (order.customerName || "").trim().toLowerCase() ||
        initialReceiverPhone.replace(/\D/g, "") !== (order.customerPhone || "").replace(/\D/g, "")
    );
    const rawDetailAddress =
      order.detailAddress || order.customerAddress || order.fullAddress || "";
    const initialPdw = [order.province, order.district, order.ward]
      .filter(Boolean)
      .join(", ");
    setDetailAddress(rawDetailAddress);
    setProvinceDistrictWard(initialPdw);
    let pickerProvince = order.province || "";
    let pickerDistrict = order.district || "";
    let pickerWard = order.ward || "";
    let pickerDetail = rawDetailAddress;
    if (pickerDetail && initialPdw && pickerDetail.toLowerCase().includes(initialPdw.toLowerCase())) {
      pickerDetail = pickerDetail
        .replace(initialPdw, "")
        .replace(/,\s*$/, "")
        .trim();
    }
    if (!pickerProvince && pickerDetail) {
      const parsed = parseVietnameseAddress(pickerDetail);
      if (parsed?.province) {
        pickerProvince = parsed.province;
        pickerDistrict = parsed.district || "";
        pickerWard = parsed.ward || "";
        pickerDetail = [parsed.hamlet, parsed.detail].filter(Boolean).join(", ");
      }
    }
    setAddressValue(
      addressPickerValueFromParts({
        province: pickerProvince,
        district: pickerDistrict,
        ward: pickerWard,
        detail: pickerDetail,
      })
    );
    setShowMoreInfo(false);
    setAddressPickerOpen(false);
    setExpectedDeliveryDate(order.expectedDeliveryDate || "");

    setCarrierProvider(order.carrierProvider || "");
    setCarrierTrackingCode(order.carrierTrackingCode || "");
    setCarrierFee(order.carrierFee || 0);
    setSpxStatusText(order.spxStatusText || "");
    setSpxTrackingLink(order.spxTrackingLink || "");
    setSpxMutualCheck(
      order.spxMutualCheck ?? (order.carrierTrackingCode ? false : true)
    );
    setSpxPartialDelivery(
      order.spxPartialDelivery ?? (order.carrierTrackingCode ? false : true)
    );
    setSpxTimeline(null);
    setSpxMessage(null);

    // Sao chep sau tung mon: sua trong modal khong mutate object don
    // trong store khi dong ma khong luu.
    setItems(
      order.items && order.items.length > 0
        ? order.items.map((it) => ({ ...it }))
        : []
    );
    setIsFreeShipping(!!order.isFreeShipping);
    setDiscount(order.discount || 0);
    setShippingFee(order.shippingFee || 0);
    setSurcharge(order.surcharge || 0);
    setTransferAmount(
      order.transferAmount ?? (order.isPaid ? order.totalAmount : 0)
    );

    setInternalNote(sanitizeInternalNote(order.internalNote) || "");
    setPrintNote(order.printNote || "");
    setStatus(order.status || "NEW");
    setIsPrinted(!!order.isPrinted);
    setProductSearch("");
    setChatNote("");
    setCarrierDimensions({ length: 0, width: 0, height: 0 });
    setOnlyChargeReturnFee(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, order?.id]);

  const orderConversation = useMemo(() => {
    if (!order?.customerId) return null;
    const selected = conversations.find((c) => c.id === selectedConversationId);
    if (selected?.customerId === order.customerId) return selected;
    return conversations.find((c) => c.customerId === order.customerId) || null;
  }, [conversations, selectedConversationId, order?.customerId]);

  // Hộp sửa đơn luôn bắt đầu từ địa chỉ snapshot của đơn. Địa chỉ khách
  // gửi chỉ tải làm gợi ý; không tự áp khi mở hộp thoại.
  useEffect(() => {
    if (!isOpen || !order) return;
    addressTouchedRef.current = false;
    setShowAddressCandidates(false);
    const localCandidates = orderConversation
      ? extractAddressCandidates(messages[orderConversation.id] || [], 5)
      : [];
    setAddressCandidates(localCandidates);
    addressCandidatesLoadedForRef.current = "";
    if (orderConversation?.id) void fetchConversationMessages(orderConversation.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, order?.id]);

  useEffect(() => {
    if (!isOpen || !orderConversation) return;
    const localCandidates = extractAddressCandidates(
      messages[orderConversation.id] || [],
      5
    );
    if (localCandidates.length > 0) {
      setAddressCandidates((prev) => {
        const byKey = new Map<string, AddressCandidate>();
        for (const c of [...localCandidates, ...prev]) {
          const key = c.fullText.toLowerCase().replace(/\s+/g, " ").trim();
          const old = byKey.get(key);
          if (!old || new Date(c.sentAt || 0).getTime() > new Date(old.sentAt || 0).getTime()) {
            byKey.set(key, c);
          }
        }
        return [...byKey.values()]
          .sort((a, b) => new Date(b.sentAt || 0).getTime() - new Date(a.sentAt || 0).getTime())
          .slice(0, 5);
      });
    }
  }, [isOpen, orderConversation?.id, messages]);

  const loadAddressCandidates = async () => {
    if (!order) return;
    const loadKey = `${order.id}|${order.customerId || ""}|${order.customerPhone || ""}`;
    if (addressCandidatesLoadedForRef.current === loadKey) return;
    addressCandidatesLoadedForRef.current = loadKey;
    setAddressCandidatesLoading(true);
    try {
      const params = new URLSearchParams();
      if (order.customerId) params.set("customerId", order.customerId);
      if (order.customerPhone) params.set("phone", order.customerPhone);
      const res = await fetch(`/api/customers/address-candidates?${params.toString()}`);
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && Array.isArray(json.candidates)) {
        setAddressCandidates((prev) => {
          const byKey = new Map<string, AddressCandidate>();
          for (const c of [...json.candidates, ...prev]) {
            const key = c.fullText.toLowerCase().replace(/\s+/g, " ").trim();
            const old = byKey.get(key);
            if (!old || new Date(c.sentAt || 0).getTime() > new Date(old.sentAt || 0).getTime()) {
              byKey.set(key, c);
            }
          }
          return [...byKey.values()]
            .sort((a, b) => new Date(b.sentAt || 0).getTime() - new Date(a.sentAt || 0).getTime())
            .slice(0, 5);
        });
      }
    } catch {
      // Không tải được gợi ý thì giữ địa chỉ đơn nguyên trạng.
      addressCandidatesLoadedForRef.current = "";
    } finally {
      setAddressCandidatesLoading(false);
    }
  };

  const openAddressCandidates = () => {
    setShowAddressCandidates(true);
    void loadAddressCandidates();
  };

  // Keyboard Shortcuts (F2: Save, F4: Print, Esc: Close)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        handleSave();
      } else if (e.key === "F4") {
        e.preventDefault();
        handlePrintOrder();
      } else if (e.key === "F9") {
        e.preventDefault();
        productSearchRef.current?.focus();
      } else if (e.key === "Escape") {
        // Mobile: Esc dong lop phu truoc (form dia chi / bang thao tac),
        // chi dong ca modal khi khong con lop phu nao.
        if (mobileAddrOpen) {
          setMobileAddrOpen(false);
          return;
        }
        if (mobileActionsOpen) {
          setMobileActionsOpen(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, items, discount, shippingFee, surcharge, transferAmount, customerName, customerPhone, mobileAddrOpen, mobileActionsOpen]);

  // Product Matching for F9 Search — cùng logic với luồng tạo đơn (PosOrderRightColumn):
  // mỗi phiên bản là một dòng kết quả riêng, chấm điểm SKU/tên rồi xếp theo điểm giảm dần.
  const matchingProducts = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    if (!query) return [];

    interface SearchItemResult {
      product: Product;
      variant?: any;
      key: string;
      sku: string;
      displayName: string;
      subText: string;
      price: number;
      stock?: number;
      score: number;
    }

    const results: SearchItemResult[] = [];

    products.forEach((p) => {
      if (p.variants && p.variants.length > 0) {
        p.variants.forEach((v: any) => {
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

    return results.sort((a, b) => b.score - a.score);
  }, [products, productSearch]);

  // Enter: thêm kết quả xếp hạng cao nhất — giống luồng tạo đơn
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (matchingProducts.length > 0) {
      const top = matchingProducts[0];
      handleAddProduct(top.product, top.variant);
    }
  };

  // Financial Calculations
  const subtotal = items.reduce((acc, it) => acc + (it.unitPrice || 0) * (it.quantity || 1), 0);
  const effectiveShipping = isFreeShipping ? 0 : shippingFee;
  const totalAmount = Math.max(0, subtotal + effectiveShipping + surcharge - discount);
  const paymentSummary = getOrderPaymentSummary({ totalAmount, transferAmount });
  const codAmount = paymentSummary.remainingCodAmount;
  const remainingAmount = codAmount;

  // Ten hien thi cua 1 dong hang = ten goc TRONG KHO (tra theo productId) —
  // khop tuyet doi voi ten trong kho, ke ca khi don cu luu ten khac chut
  // (vd don luu "Toi" nhung kho doi ten thanh "TOI"). Khong tim thay san
  // pham thi dung ten da luu bo hau to bien the. Chi de hien thi, khong
  // doi du lieu don.
  const getItemDisplayName = (it: any): string => {
    const prod = products.find((p: any) => p.id === it.productId);
    if (prod?.name) return prod.name;
    const byPrefix = products.find((p: any) => it.productId?.startsWith(p.id + "_"));
    if (byPrefix?.name) return byPrefix.name;
    return baseProductName(it.productName || it.sku || "");
  };

  // Can nang that cua 1 dong hang: uu tien weightGrams ghi tren dong,
  // neu khong co thi tra cuu danh muc (san pham / phien ban) theo productId.
  const getItemWeight = (it: any): number | undefined => {
    if (typeof it.weightGrams === "number") return it.weightGrams;
    const prod = products.find((p: any) => p.id === it.productId);
    if (prod) {
      const variant = it.variantId
        ? prod.variants?.find((v: any) => v.id === it.variantId)
        : prod.variants?.find((v: any) => `${prod.id}_${v.id}` === it.productId);
      return variant?.weightGrams ?? prod.weightGrams;
    }
    const byPrefix = products.find((p: any) => it.productId?.startsWith(p.id + "_"));
    if (byPrefix) {
      const variantId = it.productId.slice(byPrefix.id.length + 1);
      const variant = byPrefix.variants?.find((v: any) => v.id === variantId);
      return variant?.weightGrams ?? byPrefix.weightGrams;
    }
    return undefined;
  };

  // Tong khoi luong don hang = tong (can nang dong x so luong), khong con so 400 mac dinh.
  const totalWeightGrams = useMemo(
    () =>
      items.reduce((sum, it: any) => sum + (getItemWeight(it) ?? 0) * (it.quantity || 1), 0),
    [items, products]
  );

  // Trang Facebook that cua don (kenh ma don thuoc ve = trang da chat voi khach),
  // dung lam Nhan vien cham soc thay cho danh sach gia lap.
  const careChannel = useMemo(
    () => channels.find((c: any) => c.id === order?.channelId),
    [channels, order]
  );
  const careStaffDisplay = careChannel?.name || order?.channelName || "";
  // Don tu landi: cho hien nguon/kenh phai ghi "Landi giavikinhmon",
  // khong ghi ten Trang Facebook (don landi mang channelId kenh
  // Facebook mac dinh). Chi doi chu hien thi; careStaff luu xuong
  // van la careStaffDisplay nhu cu, khong doi du lieu don.
  const isLandi = isLandiOrder(order);
  const sourceDisplay = isLandi ? LANDI_SOURCE_LABEL : careStaffDisplay;

  const handleAddProduct = (prod: Product, variant?: any) => {
    // Ten mon = ten goc trong kho, KHONG gan " (ten bien the)".
    const targetName = prod.name;
    const targetSku = variant ? variant.sku : prod.sku;
    const targetPrice = variant ? Number(variant.price) || 0 : prod.basePrice || 0;

    const targetId = variant ? `${prod.id}_${variant.id}` : prod.id;
    const existingIdx = items.findIndex(
      (it) => it.sku === targetSku && (it.productId === targetId || it.productId === prod.id)
    );
    if (existingIdx >= 0) {
      setItems(
        items.map((it, i) =>
          i === existingIdx
            ? {
                ...it,
                quantity: it.quantity + 1,
                totalPrice: (it.quantity + 1) * it.unitPrice,
              }
            : it
        )
      );
    } else {
      setItems([
        ...items,
        {
          id: `item_${Date.now()}_${Math.random()}`,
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
    setProductSearch("");
  };

  const handleUpdateItemPrice = (idx: number, newPrice: number) => {
    const safePrice = Math.max(0, newPrice);
    setItems(
      items.map((it, i) =>
        i === idx
          ? { ...it, unitPrice: safePrice, totalPrice: safePrice * it.quantity }
          : it
      )
    );
  };

  const handleUpdateItemQty = (idx: number, newQty: number) => {
    if (newQty <= 0) {
      setItems(items.filter((_, i) => i !== idx));
      return;
    }
    setItems(
      items.map((it, i) =>
        i === idx
          ? { ...it, quantity: newQty, totalPrice: newQty * it.unitPrice }
          : it
      )
    );
  };

  const handleRemoveItem = (idx: number) => {
    setItems(items.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    if (!order) return;
    setIsSaving(true);
    try {
      let fullAddr = "";
      const trimmedDetail = detailAddress.trim();
      const trimmedPdw = provinceDistrictWard.trim();
      if (trimmedDetail && trimmedPdw) {
        if (trimmedDetail.toLowerCase().includes(trimmedPdw.toLowerCase())) {
          fullAddr = trimmedDetail;
        } else {
          fullAddr = `${trimmedDetail}, ${trimmedPdw}`;
        }
      } else {
        fullAddr = trimmedDetail || trimmedPdw;
      }

      const updates: Partial<Order> = {
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: customerEmail.trim(),
        customerGender: customerGender === "Nam" ? "MALE" : "FEMALE",
        customerDob: customerDob.trim(),
        receiverName: receiverDifferent ? receiverName.trim() : customerName.trim(),
        receiverPhone: receiverDifferent ? receiverPhone.trim() : customerPhone.trim(),
        customerAddress: fullAddr,
        fullAddress: fullAddr,
        province: addressValue.province,
        district: addressValue.district,
        ward: addressValue.ward,
        detailAddress: addressValue.detail || trimmedDetail,
        assignedSale,
        packingStaff,
        careStaff: careStaffDisplay || careStaff,
        marketer,
        items,
        isFreeShipping,
        weightGrams: totalWeightGrams,
        discount,
        shippingFee: effectiveShipping,
        surcharge,
        transferAmount,
        totalAmount,
        codAmount,
        isPaid: paymentSummary.isPaid,
        carrierProvider: carrierProvider || undefined,
        carrierTrackingCode: carrierTrackingCode.trim(),
        carrierFee,
        internalNote,
        printNote,
        status,
        isPrinted,
        expectedDeliveryDate,
      };

      const saved = await updateOrderInfo(order.id, updates);
      if (!saved) return;

      if (order.customerId) {
        // Địa chỉ là draft/snapshot của đơn, không ghi ngược hồ sơ khách.
        updateCustomer(order.customerId, {
          name: customerName.trim(),
          phone: customerPhone.trim(),
        });
      }

      if (onSave) {
        onSave({ ...order, ...updates });
      }
      onClose();
    } catch (e: any) {
      alert("Lỗi khi lưu đơn hàng: " + e.message);
    } finally {
      setIsSaving(false);
    }
  };

  // ---------- Helper rieng cho giao dien mobile kieu Pancake ----------
  // Khach cua don (de lay tong don / tong tien / ti le hoan that).
  const cust = order?.customerId ? (customers as any)?.[order.customerId] : undefined;
  // Ten + logo shop tren the San pham: ten Trang cua don.
  const shopName = isLandi ? LANDI_SOURCE_LABEL : careChannel?.name || order?.channelName || "";
  const shopLogo = isLandi ? "" : careChannel?.avatar || "";
  // Gio tao don dang HH:MM (mau chi hien gio).
  const createdTimeStr = (() => {
    if (!order?.createdAt) return "";
    const d = new Date(order.createdAt);
    if (Number.isNaN(d.getTime())) return "";
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  })();
  const totalQty = items.reduce((s, it: any) => s + (it.quantity || 0), 0);
  // Cac muc doi trang thai tren mobile (cung 6 muc nhu nut Trang thai desktop).
  const MOBILE_STATUS_OPTIONS: { key: OrderStatus; label: string }[] = [
    { key: "NEW", label: "Mới" },
    { key: "CONFIRMED", label: "Đã xác nhận" },
    { key: "PACKING", label: "Đang đóng hàng" },
    { key: "SHIPPED", label: "Đã gửi hàng" },
    { key: "DELIVERED", label: "Đã nhận" },
    { key: "RETURNING", label: "Đang hoàn hàng" },
    { key: "PARTIAL_RETURN", label: "Hoàn 1 phần" },
    { key: "RETURNED", label: "Đã hoàn hàng" },
  ];
  // Picker dia chi dung chung desktop/mobile. Van ghi vao hai state cu
  // detailAddress + provinceDistrictWard de payload luu don khong doi.
  const handleAddressChange = (value: AddressPickerValue) => {
    addressTouchedRef.current = true;
    setAddressValue(value);
    setDetailAddress(value.detail);
    setProvinceDistrictWard(
      [value.province, value.district, value.ward].filter(Boolean).join(", ")
    );
  };
  const applyAddressCandidate = (candidate: AddressCandidate) => {
    handleAddressChange(addressPickerValueFromParsed(candidate));
    setShowAddressCandidates(false);
  };
  const applyMobileAddressCandidate = (candidate: AddressCandidate) => {
    addressTouchedRef.current = true;
    setMobileAddressValue(addressPickerValueFromParsed(candidate));
    setShowAddressCandidates(false);
  };
  const renderAddressCandidates = (mobile = false) =>
    showAddressCandidates ? (
      <div className="mt-2">
        <div className="mb-1.5 text-xs text-[#6E6E73]">
          Địa chỉ khách đã gửi — chỉ thay địa chỉ đơn khi anh chọn.
        </div>
        <AddressCandidateList
          candidates={addressCandidates}
          selectedFullText={buildFullAddress(mobile ? mobileAddressValue : addressValue)}
          onSelect={mobile ? applyMobileAddressCandidate : applyAddressCandidate}
          loading={addressCandidatesLoading}
        />
      </div>
    ) : null;
  const openMobileAddrForm = () => {
    setAddrName(receiverDifferent ? receiverName : customerName || "");
    setAddrPhone(receiverDifferent ? receiverPhone : customerPhone || "");
    setMobileReceiverDifferent(receiverDifferent);
    setMobileAddressValue(addressValue);
    setMobileAddrOpen(true);
    openAddressCandidates();
  };
  // Bam "Xong" o form dia chi: ghi vao state don (luu that van qua nut Luu).
  const applyMobileAddrForm = () => {
    setReceiverDifferent(mobileReceiverDifferent);
    if (mobileReceiverDifferent) {
      setReceiverName(addrName.trim());
      setReceiverPhone(addrPhone.trim());
    }
    handleAddressChange(mobileAddressValue);
    setMobileAddrOpen(false);
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(formCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  // Sao chep ma van don that trong o "Ma van don" (chi hien nut khi co ma).
  const handleCopyTrackingCode = async () => {
    const code = (carrierTrackingCode || "").trim();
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
    setCopiedTracking(true);
    setTimeout(() => setCopiedTracking(false), 2000);
  };

  // Bấm SĐT ở thẻ khách hàng thì sao chép số (như sao chép mã vận đơn).
  const handleCopyPhone = async () => {
    const digits = (customerPhone || "").replace(/[^0-9+]/g, "").trim();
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
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 2000);
  };

  const carrierSimBadge = customerPhone ? detectCarrier(customerPhone) : "";

  const addressUnitChips = [addressValue.ward, addressValue.district, addressValue.province].filter(
    (unit): unit is string =>
      !!unit && !(addressValue.detail || "").toLowerCase().includes(unit.toLowerCase())
  );
  const addressSummaryDetail =
    addressValue.detail || detailAddress || provinceDistrictWard || "Chưa có địa chỉ";
  const renderAddressSummary = (onEdit: () => void, editLabel: string) => (
    <div className="rounded-lg bg-[#F5F5F7] px-3 py-2.5">
      <div className="flex items-start gap-2">
        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="break-words text-[13px] leading-snug text-foreground">
            {addressSummaryDetail}
          </div>
          {addressValue.detail && addressUnitChips.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {addressUnitChips.map((unit) => (
                <span
                  key={unit}
                  className="max-w-full truncate rounded-full border border-[#D2D2D7] bg-white px-2 py-0.5 text-[11px] text-muted-foreground"
                >
                  {unit}
                </span>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onEdit}
          className="shrink-0 text-xs font-medium text-[#0071E3]"
        >
          {editLabel}
        </button>
      </div>
    </div>
  );

  const renderMoreInfo = (suffix: string) => (
    <div className="space-y-2.5 border-t border-border pt-3">
      <div className="grid grid-cols-2 gap-2 text-[13px]">
        <div className="space-y-1">
          <Label htmlFor={`customer-gender-${suffix}`} className="text-xs font-medium text-muted-foreground">
            Giới tính
          </Label>
          <Select
            value={customerGender}
            onValueChange={(v) => setCustomerGender(v as "Nữ" | "Nam" | "Khác")}
          >
            <SelectTrigger id={`customer-gender-${suffix}`} className="h-10 w-full text-[13px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Nữ">Nữ</SelectItem>
              <SelectItem value="Nam">Nam</SelectItem>
              <SelectItem value="Khác">Khác</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`expected-delivery-${suffix}`} className="text-xs font-medium text-muted-foreground">
            Dự kiến nhận hàng
          </Label>
          <Input
            id={`expected-delivery-${suffix}`}
            type="date"
            value={expectedDeliveryDate}
            onChange={(e) => setExpectedDeliveryDate(e.target.value)}
            className="h-10 text-[13px]"
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 text-[13px]">
        <div className="space-y-1">
          <Label htmlFor={`customer-email-${suffix}`} className="text-xs font-medium text-muted-foreground">
            Địa chỉ email
          </Label>
          <Input
            id={`customer-email-${suffix}`}
            type="email"
            value={customerEmail}
            onChange={(e) => setCustomerEmail(e.target.value)}
            placeholder="Địa chỉ email"
            className="h-10 text-[13px]"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`customer-dob-${suffix}`} className="text-xs font-medium text-muted-foreground">
            Ngày sinh
          </Label>
          <Input
            id={`customer-dob-${suffix}`}
            type="date"
            value={customerDob}
            onChange={(e) => setCustomerDob(e.target.value)}
            className="h-10 text-[13px]"
          />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 text-[13px]">
        {suffix === "mobile" ? (
          <span className="min-w-0 truncate text-muted-foreground">
            Nhân viên chăm sóc: <span className="font-medium text-foreground">{sourceDisplay || "—"}</span>
          </span>
        ) : (
          <span />
        )}
        <Button variant="outline" size="sm" className="h-8 shrink-0 px-2.5 text-xs">
          <Plus className="h-3 w-3" /> Thêm thẻ
        </Button>
      </div>
      <div className="space-y-1 rounded-lg bg-[#F5F5F7] p-2.5 text-xs text-muted-foreground">
        {order?.adId ? (
          <div className="break-all">
            Ads ID: <span className="tabular-nums text-foreground">{order.adId}</span>
          </div>
        ) : null}
        <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
          <span>
            Tổng chi tiêu:{" "}
            <strong className="font-medium tabular-nums text-foreground">
              {(cust?.totalSpent ?? 0).toLocaleString("vi-VN")} đ
            </strong>
          </span>
          <span>
            Đơn thành công:{" "}
            <strong className="font-medium tabular-nums text-emerald-700">{cust?.totalOrders ?? 0}</strong>
          </span>
          <span>
            Tỉ lệ hoàn:{" "}
            <strong className="font-medium tabular-nums text-foreground">{cust?.returnRate ?? 0}%</strong>
          </span>
        </div>
        <div>Lần mua cuối: Chưa có dữ liệu</div>
      </div>
    </div>
  );

  // Nut "Trang thai" o thanh duoi — dang NHAT kieu shadcn (nen soft + chu fg
  // + vien fg/20), lay tu token status long nhau trong tailwind.config
  // (colors.status: soft = nen, fg = chu). Dinh nghia 1 lan tai day, viet
  // du class theo tung trang thai de Tailwind quet duoc (khong dung template).
  const STATUS_SOFT: Record<string, string> = {
    NEW: "border-status-new-fg/20 bg-status-new-soft text-status-new-fg",
    PENDING_STOCK:
      "border-status-waitingStock-fg/20 bg-status-waitingStock-soft text-status-waitingStock-fg",
    CONFIRMED:
      "border-status-confirmed-fg/20 bg-status-confirmed-soft text-status-confirmed-fg",
    PACKING:
      "border-status-packing-fg/20 bg-status-packing-soft text-status-packing-fg",
    WAITING_SHIPPER:
      "border-status-waitingShipper-fg/20 bg-status-waitingShipper-soft text-status-waitingShipper-fg",
    SHIPPED:
      "border-status-shipped-fg/20 bg-status-shipped-soft text-status-shipped-fg",
    DELIVERED:
      "border-status-received-fg/20 bg-status-received-soft text-status-received-fg",
    PAID: "border-status-paid-fg/20 bg-status-paid-soft text-status-paid-fg",
    RETURNING:
      "border-status-returning-fg/20 bg-status-returning-soft text-status-returning-fg",
    EXCHANGING:
      "border-status-exchanging-fg/20 bg-status-exchanging-soft text-status-exchanging-fg",
    PARTIAL_RETURN:
      "border-status-partialReturn-fg/20 bg-status-partialReturn-soft text-status-partialReturn-fg",
    RETURNED:
      "border-status-returned-fg/20 bg-status-returned-soft text-status-returned-fg",
    CANCELLED:
      "border-status-cancelled-fg/20 bg-status-cancelled-soft text-status-cancelled-fg",
  };
  // Variant Badge shadcn tuong ung moi trang thai (dinh nghia 1 lan tai day).
  const STATUS_BADGE_VARIANT: Record<string, React.ComponentProps<typeof Badge>["variant"]> = {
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
  const STATUS_LABEL_FULL: Record<string, string> = {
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

  if (!order) return null;

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        onPointerDownOutside={(e) => e.preventDefault()}
        // Mobile: full man hinh (100dvh x 100vw, khong bo goc) de de xem thao
        // tac bang ngon tay. Desktop: giu khung 1100px nhu cu.
        className="flex h-[100dvh] max-h-[100dvh] w-[100vw] max-w-[100vw] select-none flex-col gap-0 overflow-hidden rounded-none p-0 font-sans text-[13px] leading-5 md:h-[95vh] md:max-h-[95vh] md:w-[calc(100vw-64px)] md:max-w-[1100px] md:rounded-lg"
      >
        {/* 1. TOP HEADER BAR (chi hien tren desktop; mobile dung header Pancake rieng) */}
        <DialogHeader className="flex shrink-0 flex-row items-center justify-between space-y-0 border-b bg-background px-4 py-2.5 pr-12 text-left max-md:hidden">
          {/* Left: Code, Assignee, System Badge */}
          <div className="flex items-center space-x-3">
            {/* Order Code */}
            <div className="flex items-center space-x-1 text-[13px] font-medium">
              <DialogTitle className="text-[13px] font-medium text-muted-foreground">
                {formCode}
              </DialogTitle>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleCopyCode}
                title="Sao chép mã đơn"
                className="h-9 w-9 text-muted-foreground hover:text-foreground"
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title="Xem chi tiết trên kênh"
                className="h-9 w-9 text-muted-foreground hover:text-foreground"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title="Lịch sử đơn hàng"
                className="h-9 w-9 text-muted-foreground hover:text-foreground"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </Button>
              {copiedCode && <Badge variant="secondary" className="font-medium">✓ Đã chép</Badge>}
            </div>

            <Separator orientation="vertical" className="h-4" />

            {/* Phân công cho */}
            <div className="flex items-center space-x-1.5 text-xs text-muted-foreground">
              <span>Phân công cho</span>
              <Edit2 className="h-3 w-3 cursor-pointer text-muted-foreground" />
              <div className="flex cursor-pointer items-center space-x-1 rounded-full bg-muted px-2 py-0.5 font-medium text-foreground hover:bg-accent">
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 text-xs font-medium text-white">
                  {assignedSale.charAt(0)}
                </span>
                <span>{assignedSale}</span>
              </div>
            </div>

            <Separator orientation="vertical" className="h-4" />

            {/* Badge Hệ thống + trạng thái đơn */}
            <Badge variant="secondary" className="gap-1.5 font-medium">
              <span className="h-2 w-2 rounded-full bg-slate-400" />
              Hệ thống
            </Badge>
          </div>

          {/* Right Toolbar (nut dong X la cua shadcn Dialog, o goc phai) */}
          <div className="flex items-center space-x-1 text-muted-foreground">
            <Button variant="ghost" size="icon" title="Lịch sử" className="h-9 w-9">
              <History className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" title="Khóa chỉnh sửa" className="h-9 w-9">
              <Lock className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" title="Toàn màn hình" className="h-9 w-9">
              <Maximize2 className="h-4 w-4" />
            </Button>
          </div>
        </DialogHeader>

        {/* MOBILE kieu Pancake: header + 3 tab + noi dung cuon + footer Thao tac/Luu.
            Chi hien duoi md; desktop dung header/body/footer o tren. */}
        <div className="flex min-h-0 flex-1 flex-col bg-[#F5F5F7] md:hidden">
          {/* Header mobile: back + ma don + link + menu */}
          <div className="flex shrink-0 items-center gap-1 bg-white px-3 pb-2 pt-3">
            <button
              type="button"
              aria-label="Quay lại"
              onClick={onClose}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F5F5F7] text-foreground"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <span className="text-[17px] font-semibold text-foreground">{formCode}</span>
            <div className="ml-auto flex items-center">
              <button
                type="button"
                aria-label="Sao chép mã đơn"
                onClick={handleCopyCode}
                className="flex h-10 w-10 items-center justify-center text-foreground"
              >
                <Link2 className="h-5 w-5" />
              </button>
              <HoverDropdownMenu
                trigger={
                  <button
                    type="button"
                    aria-label="Menu"
                    className="flex h-10 w-10 items-center justify-center text-foreground"
                  >
                    <Menu className="h-5 w-5" />
                  </button>
                }
                align="end"
                contentClassName="w-52"
              >
                {status !== "CANCELLED" && status !== "RETURNED" && (
                  <DropdownMenuItem onSelect={handlePrintOrder} className="cursor-pointer">
                    <Printer />
                    <span>In đơn</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={handleCopyCode} className="cursor-pointer">
                  <Copy />
                  <span>Sao chép mã đơn</span>
                </DropdownMenuItem>
                {canCancelOrder(status) && (
                  <DropdownMenuItem
                    onSelect={() => setShowCancelModal(true)}
                    className="cursor-pointer text-destructive focus:bg-destructive/10 focus:text-destructive"
                  >
                    <Trash2 />
                    <span>Hủy đơn</span>
                  </DropdownMenuItem>
                )}
              </HoverDropdownMenu>
            </div>
          </div>
          {copiedCode && (
            <div className="shrink-0 bg-white px-4 pb-1 text-xs font-medium text-emerald-600">
              ✓ Đã chép mã đơn
            </div>
          )}
          {/* 3 tab: San pham / Khach hang / Thanh toan */}
          <div className="flex shrink-0 bg-white px-2">
            {(
              [
                { key: "PRODUCT", label: "Sản phẩm" },
                { key: "CUSTOMER", label: "Khách hàng" },
                { key: "PAYMENT", label: "Thanh toán" },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setMobileTab(t.key)}
                className={`flex-1 border-b-2 py-2.5 text-[13px] ${
                  mobileTab === t.key
                    ? "border-[#2563EB] font-medium text-foreground"
                    : "border-transparent text-muted-foreground"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {/* Noi dung cuon */}
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2">
            {mobileTab === "PRODUCT" && (
              <>
                {/* The Thong tin */}
                <div className="rounded-[18px] bg-white p-3">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-semibold text-foreground">Thông tin</span>
                    <HoverDropdownMenu
                      trigger={
                        <button
                          type="button"
                          style={{ backgroundColor: STATUS_PILL_SOLID[status] || "#8C8C8C" }}
                          className="flex h-7 items-center gap-1 rounded-md px-2.5 text-[13px] font-medium text-white"
                        >
                          <span>{STATUS_LABEL_FULL[status] || status}</span>
                          <Pencil className="h-3 w-3" />
                        </button>
                      }
                      align="start"
                      contentClassName="w-44"
                    >
                      {MOBILE_STATUS_OPTIONS.map((s) => (
                        <DropdownMenuItem
                          key={s.key}
                          onSelect={() => setStatus(s.key)}
                          className="cursor-pointer justify-between"
                        >
                          <span>{s.label}</span>
                          {status === s.key && <Check className="h-3.5 w-3.5" />}
                        </DropdownMenuItem>
                      ))}
                    </HoverDropdownMenu>
                    <button
                      type="button"
                      onClick={() => setMobileActionsOpen(true)}
                      className="ml-auto flex items-center gap-0.5 text-[13px] text-muted-foreground"
                    >
                      Chỉnh sửa
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-[13px]">
                    <span className="text-muted-foreground">Tạo lúc</span>
                    <span className="font-medium tabular-nums text-foreground">{createdTimeStr}</span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-[13px]">
                    <span className="text-muted-foreground">Loại đơn</span>
                    <span className="rounded-md border border-[#D2D2D7] px-2.5 py-1 text-[13px] text-muted-foreground">
                      {order?.channelId === "POS" ? "Tại quầy" : "Online"}
                    </span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-[13px]">
                    <span className="text-muted-foreground">Tạo bởi</span>
                    <span className="flex items-center gap-2 font-medium text-foreground">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#C81E1E] text-xs font-medium text-white">
                        {(assignedSale || "H").charAt(0)}
                      </span>
                      {assignedSale}
                    </span>
                  </div>
                </div>
                {/* The San pham */}
                <div className="rounded-[18px] bg-white p-3">
                  <div className="flex items-center">
                    <span className="text-[14px] font-semibold text-foreground">Sản phẩm</span>
                    <button
                      type="button"
                      onClick={() => setMobileProductPickerOpen((v) => !v)}
                      className="ml-auto flex items-center gap-0.5 text-[13px] text-muted-foreground"
                    >
                      Chỉnh sửa
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 text-[13px]">
                    <span className="flex min-w-0 items-center gap-2 text-foreground">
                      {isLandi ? (
                        <span
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F97316] text-[15px] font-bold leading-none text-white"
                          title="Đơn từ Landi giavikinhmon"
                          aria-label="Đơn từ Landi giavikinhmon"
                        >
                          L
                        </span>
                      ) : shopLogo ? (
                        <img src={shopLogo} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted">
                          <Store className="h-4 w-4 text-muted-foreground" />
                        </span>
                      )}
                      <span className="truncate">{shopName || "—"}</span>
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      Số mẫu mã: <span className="font-medium text-foreground">{items.length}</span>
                    </span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[13px]">
                    <span className="flex min-w-0 items-center gap-2 text-foreground">
                      <Warehouse className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{order?.warehouseName || "—"}</span>
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      Số lượng SP: <span className="font-medium text-foreground">{totalQty}</span>
                    </span>
                  </div>
                  {/* Cac dong hang: ten + gia + tang/giam SL + xoa */}
                  {items.map((it: any, idx: number) => (
                    <div key={it.id || idx} className="mt-3 flex items-center gap-2 border-t border-border pt-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium text-foreground">
                          {getItemDisplayName(it)}
                        </div>
                        <div className="text-[13px] tabular-nums text-muted-foreground">
                          {(it.unitPrice || 0).toLocaleString("vi-VN")} đ
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center rounded-lg border border-[#D2D2D7]">
                        <button
                          type="button"
                          aria-label="Giảm số lượng"
                          onClick={() => handleUpdateItemQty(idx, (it.quantity || 1) - 1)}
                          className="p-2 text-foreground"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <span className="w-7 text-center text-[13px] font-medium tabular-nums">
                          {it.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label="Tăng số lượng"
                          onClick={() => handleUpdateItemQty(idx, (it.quantity || 1) + 1)}
                          className="p-2 text-foreground"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                      <span className="w-[74px] shrink-0 text-right text-[13px] font-medium tabular-nums text-foreground">
                        {((it.unitPrice || 0) * (it.quantity || 1)).toLocaleString("vi-VN")} đ
                      </span>
                      <button
                        type="button"
                        aria-label="Xóa sản phẩm"
                        onClick={() => handleRemoveItem(idx)}
                        className="shrink-0 p-1.5 text-muted-foreground"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  {/* Tim + them san pham */}
                  {mobileProductPickerOpen && (
                    <div className="mt-3 space-y-2">
                      <div className="relative">
                        <Input
                          value={productSearch}
                          onChange={(e) => setProductSearch(e.target.value)}
                          placeholder="Tìm sản phẩm..."
                          className="h-11 pr-9 text-[14px]"
                        />
                        <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      </div>
                      {productSearch.trim() !== "" && matchingProducts.length === 0 && (
                        <div className="text-[13px] text-muted-foreground">Không tìm thấy sản phẩm phù hợp</div>
                      )}
                      {matchingProducts.slice(0, 8).map((item: any, idx: number) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleAddProduct(item.product, item.variant)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-border px-3 py-2.5 text-left"
                        >
                          <span className="block min-w-0 flex-1 truncate text-[13px] text-foreground">
                            {item.displayName || item.product?.name}
                          </span>
                          <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                            {(item.price || 0).toLocaleString("vi-VN")} đ
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setMobileProductPickerOpen((v) => !v)}
                    className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#D2D2D7] text-[13px] font-medium text-foreground"
                  >
                    <Plus className="h-5 w-5" />
                    Thêm sản phẩm
                  </button>
                </div>
              </>
            )}
            {mobileTab === "CUSTOMER" && (
              <>
                {/* Khach hang + nhan hang gon: ten/SDT/dia chi chi hien 1 lan */}
                <div className="rounded-[18px] bg-white p-3">
                  <div className="flex items-center gap-2">
                    <CustomerAvatar
                      name={customerName}
                      avatar={cust?.avatar || (order as any)?.customerAvatar || ""}
                      customerId={order?.customerId || ""}
                      sizeClassName="w-8 h-8"
                      showBadge={false}
                      clickable={false}
                    />
                    <span className="text-[14px] font-semibold text-foreground">
                      Khách hàng &amp; nhận hàng
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMoreInfo((v) => !v)}
                      className="ml-auto flex shrink-0 items-center gap-0.5 text-[13px] font-medium text-[#0071E3]"
                      aria-expanded={showMoreInfo}
                    >
                      Thông tin thêm
                      <ChevronDown className={`h-4 w-4 transition-transform ${showMoreInfo ? "rotate-180" : ""}`} />
                    </button>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <label className="min-w-0 text-xs font-medium text-muted-foreground">
                      Tên khách
                      <input
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Tên khách hàng"
                        className="mt-1 h-11 w-full min-w-0 rounded-lg border border-[#D2D2D7] px-3 text-[14px] text-foreground"
                      />
                    </label>
                    <label className="min-w-0 text-xs font-medium text-muted-foreground">
                      Số điện thoại{carrierSimBadge ? ` · ${carrierSimBadge}` : ""}
                      <input
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        inputMode="tel"
                        placeholder="Số điện thoại"
                        className="mt-1 h-11 w-full min-w-0 rounded-lg border border-[#D2D2D7] px-3 text-[14px] tabular-nums text-foreground"
                      />
                    </label>
                  </div>
                  <div className="mt-3">
                    <div className="mb-1.5 text-xs font-medium text-muted-foreground">
                      Địa chỉ giao hàng
                    </div>
                    {renderAddressSummary(openMobileAddrForm, "Sửa")}
                  </div>
                  <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 text-[13px] text-foreground">
                    <span>Người nhận khác</span>
                    <input
                      type="checkbox"
                      checked={receiverDifferent}
                      onChange={(e) => setReceiverDifferent(e.target.checked)}
                      className="h-4 w-4 accent-[#0071E3]"
                    />
                  </label>
                  {receiverDifferent && (
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <label className="min-w-0 text-xs font-medium text-muted-foreground">
                        Tên người nhận
                        <input
                          value={receiverName}
                          onChange={(e) => setReceiverName(e.target.value)}
                          placeholder="Tên người nhận"
                          className="mt-1 h-11 w-full min-w-0 rounded-lg border border-[#D2D2D7] px-3 text-[14px] text-foreground"
                        />
                      </label>
                      <label className="min-w-0 text-xs font-medium text-muted-foreground">
                        SĐT người nhận
                        <input
                          value={receiverPhone}
                          onChange={(e) => setReceiverPhone(e.target.value)}
                          inputMode="tel"
                          placeholder="SĐT người nhận"
                          className="mt-1 h-11 w-full min-w-0 rounded-lg border border-[#D2D2D7] px-3 text-[14px] tabular-nums text-foreground"
                        />
                      </label>
                    </div>
                  )}
                  {showMoreInfo && <div className="mt-3">{renderMoreInfo("mobile")}</div>}
                </div>
                {/* The Van chuyen */}
                <div className="rounded-[18px] bg-white p-3">
                  <div className="flex items-center">
                    <span className="text-[14px] font-semibold text-foreground">Vận chuyển</span>
                    <button
                      type="button"
                      onClick={() => setMobileShipEditOpen((v) => !v)}
                      className="ml-auto flex items-center gap-0.5 text-[13px] text-muted-foreground"
                    >
                      Chỉnh sửa
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-[13px]">
                    <span className="text-muted-foreground">Đơn vị VC</span>
                    <span className="font-medium text-foreground">{carrierProvider || "--"}</span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-[13px]">
                    <span className="text-muted-foreground">Phí</span>
                    <span className="font-medium tabular-nums text-foreground">
                      {(carrierFee || 0).toLocaleString("vi-VN")} đ
                    </span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-[13px]">
                    <span className="text-muted-foreground">Mã vận đơn</span>
                    <span className="font-medium text-foreground">{carrierTrackingCode || "--"}</span>
                  </div>
                  {mobileShipEditOpen && (
                    <div className="mt-3 space-y-2 border-t border-border pt-3">
                      <select
                        value={carrierProvider}
                        onChange={(e) => setCarrierProvider(e.target.value as CarrierProvider | "")}
                        className="h-11 w-full rounded-lg border border-[#D2D2D7] bg-white px-3 text-[14px]"
                      >
                        <option value="">Chưa chọn ĐVVC</option>
                        <option value="SPX">Shopee Xpress (SPX)</option>
                        <option value="GHN">Giao Hàng Nhanh (GHN)</option>
                        <option value="GHTK">Giao Hàng Tiết Kiệm (GHTK)</option>
                        <option value="VIETTEL_POST">Viettel Post</option>
                        <option value="JT_EXPRESS">J&T Express</option>
                      </select>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min="0"
                          value={carrierFee || ""}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => setCarrierFee(Number(e.target.value) || 0)}
                          placeholder="Phí vận chuyển"
                          className="h-11 w-full rounded-lg border border-[#D2D2D7] px-3 text-[14px]"
                        />
                        <input
                          type="text"
                          value={carrierTrackingCode}
                          onChange={(e) => setCarrierTrackingCode(e.target.value)}
                          placeholder="Mã vận đơn"
                          className="h-11 w-full rounded-lg border border-[#D2D2D7] px-3 text-[14px]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
            {mobileTab === "PAYMENT" && (
              <>
                {/* The Thanh toan */}
                <div className="rounded-[18px] bg-white p-3">
                  <div className="flex items-center">
                    <span className="text-[14px] font-semibold text-foreground">Thanh toán</span>
                    <button
                      type="button"
                      onClick={() => setMobilePayEditOpen((v) => !v)}
                      className="ml-auto flex items-center gap-0.5 text-[13px] text-muted-foreground"
                    >
                      Chỉnh sửa
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-3 space-y-2.5 text-[13px]">
                    <div className="flex justify-between">
                      <span className="text-foreground">Tổng số tiền</span>
                      <span className="font-medium tabular-nums text-foreground">
                        {subtotal.toLocaleString("vi-VN")} đ
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-foreground">Giảm giá</span>
                      <span className="font-medium tabular-nums text-[#16A34A]">
                        {discount.toLocaleString("vi-VN")} đ
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-foreground">Phí vận chuyển</span>
                      <span className="font-medium tabular-nums text-foreground">
                        {effectiveShipping.toLocaleString("vi-VN")} đ
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-dashed border-border pt-2.5">
                      <span className="text-foreground">Cần thanh toán</span>
                      <span className="font-semibold tabular-nums text-[#2563EB]">
                        {totalAmount.toLocaleString("vi-VN")} đ
                      </span>
                    </div>
                    {surcharge > 0 && (
                      <div className="flex justify-between">
                        <span className="text-foreground">Phụ thu</span>
                        <span className="font-medium tabular-nums text-foreground">
                          {surcharge.toLocaleString("vi-VN")} đ
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-foreground">{paymentSummary.label}</span>
                      <span
                        className={`font-medium tabular-nums ${
                          paymentSummary.kind === "paid"
                            ? "text-[#16A34A]"
                            : paymentSummary.kind === "overpaid"
                              ? "text-[#DC2626]"
                              : "text-[#0071E3]"
                        }`}
                      >
                        {paymentSummary.amount.toLocaleString("vi-VN")} đ
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-foreground">Đã chuyển khoản</span>
                      <span className="font-medium tabular-nums text-[#16A34A]">
                        {transferAmount.toLocaleString("vi-VN")} đ
                      </span>
                    </div>
                  </div>
                  {mobilePayEditOpen && (
                    <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3">
                      <label className="text-xs text-muted-foreground">
                        Giảm giá
                        <input
                          type="number"
                          min="0"
                          value={discount || ""}
                          placeholder="0"
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                          className="mt-1 h-11 w-full rounded-lg border border-[#D2D2D7] px-2 text-[14px] text-foreground"
                        />
                      </label>
                      <label className="text-xs text-muted-foreground">
                        Phí ship
                        <input
                          type="number"
                          min="0"
                          value={shippingFee || ""}
                          placeholder="0"
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => setShippingFee(Number(e.target.value) || 0)}
                          className="mt-1 h-11 w-full rounded-lg border border-[#D2D2D7] px-2 text-[14px] text-foreground"
                        />
                      </label>
                      <label className="text-xs text-muted-foreground">
                        Đã thanh toán
                        <input
                          type="number"
                          min="0"
                          value={transferAmount || ""}
                          placeholder="0"
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => setTransferAmount(Number(e.target.value) || 0)}
                          className="mt-1 h-11 w-full rounded-lg border border-[#D2D2D7] px-2 text-[14px] text-foreground"
                        />
                      </label>
                      <label className="col-span-3 flex items-center gap-2 text-[14px] text-foreground">
                        <input
                          type="checkbox"
                          checked={isFreeShipping}
                          onChange={(e) => setIsFreeShipping(e.target.checked)}
                          className="h-4 w-4"
                        />
                        Miễn phí giao hàng
                      </label>
                    </div>
                  )}
                </div>
                {/* The Ghi chu */}
                <div className="rounded-[18px] bg-white p-3">
                  <div className="text-[14px] font-semibold text-foreground">Ghi chú</div>
                  <textarea
                    value={internalNote}
                    onChange={(e) => setInternalNote(e.target.value)}
                    placeholder="Ghi chú nội bộ..."
                    rows={3}
                    className="mt-3 w-full rounded-lg border border-[#D2D2D7] px-3 py-2 text-[14px]"
                  />
                  <textarea
                    value={printNote}
                    onChange={(e) => setPrintNote(e.target.value)}
                    placeholder="Ghi chú in trên phiếu gửi..."
                    rows={2}
                    className="mt-2 w-full rounded-lg border border-[#D2D2D7] px-3 py-2 text-[14px]"
                  />
                </div>
              </>
            )}
          </div>
          {/* Footer: Thao tac + Luu */}
          <div className="flex shrink-0 items-center gap-2 border-t border-[#D2D2D7] bg-white px-3 pt-2.5" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
            <div className="shrink-0 leading-tight">
              <div className="text-[11px] text-[#6E6E73]">COD</div>
              <div className="text-[14px] font-semibold tabular-nums text-[#1D1D1F]">{codAmount.toLocaleString("vi-VN")}₫</div>
            </div>
            <button
              type="button"
              onClick={() => setMobileActionsOpen(true)}
              className="h-11 flex-1 rounded-full border border-[#D2D2D7] bg-white text-[14px] font-medium text-foreground"
            >
              Thao tác
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="h-11 flex-1 rounded-full bg-[#0071E3] text-[14px] font-semibold text-white disabled:opacity-60"
            >
              {isSaving ? "Đang lưu..." : "Lưu"}
            </button>
          </div>
          {/* Bang thao tac (bottom sheet) */}
          {mobileActionsOpen && (
            <div
              className="absolute inset-0 z-50 flex flex-col justify-end bg-black/50"
              onClick={() => setMobileActionsOpen(false)}
            >
              <div
                className="rounded-t-2xl bg-white px-4 pb-6 pt-3"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#D2D2D7]" />
                <div className="mb-1 text-[13px] font-medium uppercase tracking-wide text-muted-foreground">
                  Đổi trạng thái
                </div>
                {MOBILE_STATUS_OPTIONS.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => {
                      setStatus(s.key);
                      setMobileActionsOpen(false);
                    }}
                    className="flex w-full items-center justify-between py-3 text-[14px] text-foreground"
                  >
                    <span>{s.label}</span>
                    {status === s.key && <Check className="h-4 w-4 text-[#2563EB]" />}
                  </button>
                ))}
                <div className="my-2 border-t border-border" />
                {status !== "CANCELLED" && status !== "RETURNED" && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileActionsOpen(false);
                      handlePrintOrder();
                    }}
                    className="flex w-full items-center gap-2 py-3 text-[14px] text-foreground"
                  >
                    <Printer className="h-4 w-4" />
                    In đơn
                  </button>
                )}
                {canCancelOrder(status) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileActionsOpen(false);
                      setShowCancelModal(true);
                    }}
                    className="flex w-full items-center gap-2 py-3 text-[14px] text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                    Hủy đơn
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMobileActionsOpen(false)}
                  className="mt-2 h-12 w-full rounded-xl bg-[#F5F5F7] text-[14px] font-medium text-foreground"
                >
                  Đóng
                </button>
              </div>
            </div>
          )}
          {/* Form dia chi nhan hang (full-screen trong dialog) */}
          {mobileAddrOpen && (
            <div className="absolute inset-0 z-50 flex flex-col bg-white">
              <div className="flex shrink-0 items-center gap-1 bg-white px-3 pb-2 pt-3">
                <button
                  type="button"
                  aria-label="Quay lại"
                  onClick={() => setMobileAddrOpen(false)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F5F5F7] text-foreground"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <span className="text-[17px] font-semibold text-foreground">Địa chỉ nhận hàng</span>
              </div>
              <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
                <label className="flex cursor-pointer items-center justify-between gap-3 text-[14px] text-foreground">
                  <span>Người nhận khác</span>
                  <input
                    type="checkbox"
                    checked={mobileReceiverDifferent}
                    onChange={(e) => setMobileReceiverDifferent(e.target.checked)}
                    className="h-4 w-4 accent-[#0071E3]"
                  />
                </label>
                {mobileReceiverDifferent && (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="min-w-0 text-[13px] text-foreground">
                      Tên người nhận
                      <input
                        value={addrName}
                        onChange={(e) => setAddrName(e.target.value)}
                        className="mt-1.5 h-11 w-full min-w-0 rounded-xl border border-[#D2D2D7] px-3 text-[14px]"
                      />
                    </label>
                    <label className="min-w-0 text-[13px] text-foreground">
                      SĐT người nhận
                      <input
                        value={addrPhone}
                        onChange={(e) => setAddrPhone(e.target.value)}
                        inputMode="tel"
                        className="mt-1.5 h-11 w-full min-w-0 rounded-xl border border-[#D2D2D7] px-3 text-[14px] tabular-nums"
                      />
                    </label>
                  </div>
                )}
                <AddressPicker
                  key={`edit-${orderConversation?.id || "no-conv"}-${order.customerId}-${order.id}-mobile`}
                  compact
                  value={mobileAddressValue}
                  onChange={(value) => {
                    addressTouchedRef.current = true;
                    setMobileAddressValue(value);
                  }}
                  onAddressFocus={openAddressCandidates}
                  onAdminPickerOpen={() => setShowAddressCandidates(false)}
                />
                {renderAddressCandidates(true)}
              </div>
              <div className="flex shrink-0 gap-3 px-4 pb-4 pt-3">
                <button
                  type="button"
                  onClick={() => setMobileAddrOpen(false)}
                  className="h-12 flex-1 rounded-xl border border-[#D2D2D7] bg-white text-[14px] font-medium text-foreground"
                >
                  Huỷ
                </button>
                <button
                  type="button"
                  onClick={applyMobileAddrForm}
                  className="h-12 flex-1 rounded-xl bg-[#2563EB] text-[14px] font-semibold text-white"
                >
                  Xong
                </button>
              </div>
            </div>
          )}
          {/* Toast mobile */}
          {mobileToast && (
            <div className="absolute bottom-24 left-1/2 z-[60] -translate-x-1/2 whitespace-nowrap rounded-full bg-zinc-900 px-4 py-2 text-[13px] text-white shadow-lg">
              {mobileToast}
            </div>
          )}
        </div>

        {/* 2. MAIN BODY (SCROLLABLE 2 COLUMNS) — chi hien tren desktop */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto bg-[#F5F5F7] p-3 max-md:hidden lg:grid-cols-12">
          {/* LEFT COLUMN: PRODUCTS, FINANCIALS, PAYMENT, NOTES (8 cols) */}
          <div className="space-y-3.5 lg:col-span-8">
            {/* BOX 1: SẢN PHẨM & TÌM KIẾM */}
            <Card className="space-y-3 border-0 p-3.5 shadow-none">
              {/* Tabs: Sản phẩm | Combo + Search F9 */}
              <div className="flex flex-col gap-2 border-b pb-2.5 sm:flex-row sm:items-center sm:justify-between">
                <Tabs
                  value={productTab}
                  onValueChange={(v) => setProductTab(v as "PRODUCT" | "COMBO")}
                >
                  <TabsList>
                    <TabsTrigger value="PRODUCT" className="text-[13px]">Sản phẩm</TabsTrigger>
                    <TabsTrigger value="COMBO" className="text-[13px]">Combo</TabsTrigger>
                  </TabsList>
                </Tabs>

                <div className="flex items-center space-x-2">
                  {/* Search input with F9 */}
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      ref={productSearchRef}
                      type="text"
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                      onKeyDown={handleSearchKeyDown}
                      placeholder="Tìm sản phẩm (F9)"
                      className="h-10 w-48 pl-8 pr-3 text-[13px] font-medium sm:w-60"
                    />

                    {/* F9 suggestions dropdown */}
                    {productSearch && (
                      <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-56 divide-y overflow-y-auto rounded-lg border bg-popover shadow-lg">
                        {matchingProducts.length === 0 ? (
                          <div className="p-3 text-center text-muted-foreground">
                            Không tìm thấy sản phẩm
                          </div>
                        ) : (
                          matchingProducts.map((item, idx) => (
                            <div
                              key={item.key}
                              onClick={() => handleAddProduct(item.product, item.variant)}
                              className={cn(
                                "flex cursor-pointer items-center justify-between p-2 transition-colors hover:bg-accent",
                                idx === 0 && "bg-accent/60"
                              )}
                            >
                              <div className="min-w-0 pr-2">
                                <span className="block truncate font-medium text-foreground">
                                  {item.displayName}
                                </span>
                                <span className="block truncate text-xs text-muted-foreground">
                                  {item.subText}
                                </span>
                              </div>
                              <div className="shrink-0 text-right">
                                <span className="block font-medium text-foreground">
                                  {item.price.toLocaleString("vi-VN")} đ
                                </span>
                                {item.stock !== undefined && item.stock !== null && (
                                  <span className="text-[11px] tabular-nums text-muted-foreground">
                                    Còn: {item.stock}
                                  </span>
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center space-x-1.5">
                    <Checkbox
                      id="only-in-stock"
                      checked={onlyInStock}
                      onCheckedChange={(v) => setOnlyInStock(v === true)}
                    />
                    <Label
                      htmlFor="only-in-stock"
                      className="cursor-pointer text-xs font-normal text-muted-foreground"
                    >
                      Còn hàng
                    </Label>
                  </div>
                </div>
              </div>

              {/* Subhead count & Filter in Order */}
              <div className="flex items-center justify-between rounded-lg border bg-muted/60 p-2 text-xs text-muted-foreground">
                <div className="flex items-center space-x-3">
                  <span>
                    Số mẫu mã: <strong className="text-foreground">{items.length}</strong>
                  </span>
                  <span>
                    Số lượng SP:{" "}
                    <strong className="text-foreground">
                      {items.reduce((sum, it) => sum + (it.quantity || 1), 0)}
                    </strong>
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Chụp ảnh / Tải ảnh"
                    className="h-7 w-7 text-muted-foreground"
                  >
                    <Camera className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              {/* Items List — bang shadcn, dong gon */}
              {items.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground">
                  Đơn hàng chưa có sản phẩm nào. Dùng ô tìm kiếm phía trên để thêm sản phẩm.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="h-8 px-3 text-xs">Sản phẩm</TableHead>
                      <TableHead className="h-8 px-2 text-right text-xs">Đơn giá</TableHead>
                      <TableHead className="h-8 px-2 text-center text-xs">SL</TableHead>
                      <TableHead className="h-8 px-2 text-right text-xs">Thành tiền</TableHead>
                      <TableHead className="h-8 w-16 px-1" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((it, idx) => (
                      <TableRow key={it.id || idx}>
                        {/* Sản phẩm: thumb + ten + meta */}
                        <TableCell className="px-3 py-2">
                          <div className="flex items-start space-x-2.5">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground">
                              <ShoppingBag className="h-4 w-4 text-muted-foreground/50" />
                            </div>
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="secondary" className="px-1.5 py-0 text-[11px] font-medium uppercase">
                                  {it.sku ? it.sku.split("-")[0] : "SP"}
                                </Badge>
                                <Badge variant="outline" className="px-1.5 py-0 text-[11px] font-medium uppercase">
                                  {it.sku || "V1"}
                                </Badge>
                                <span className="truncate text-xs font-medium text-foreground">
                                  {getItemDisplayName(it)}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                                <span className="rounded bg-muted px-1 text-foreground">
                                  {getItemWeight(it) !== undefined ? `${getItemWeight(it)} g` : "—"}
                                </span>
                                <button
                                  onClick={() => {
                                    const note = prompt(
                                      "Nhập ghi chú cho sản phẩm này:",
                                      it.itemNote || ""
                                    );
                                    if (note !== null) {
                                      setItems(
                                        items.map((item, i) =>
                                          i === idx ? { ...item, itemNote: note } : item
                                        )
                                      );
                                    }
                                  }}
                                  className="flex items-center space-x-1 text-foreground hover:underline"
                                >
                                  <User className="h-3 w-3 text-muted-foreground" />
                                  <span>
                                    {it.itemNote ? `Ghi chú: ${it.itemNote}` : "Ghi chú"}
                                  </span>
                                </button>
                                <span>Thuế: 0 %</span>
                                <span>Khuyến mãi: 0 đ</span>
                              </div>
                            </div>
                          </div>
                        </TableCell>
                        {/* Đơn giá */}
                        <TableCell className="px-2 py-2">
                          <div className="flex items-center justify-end space-x-1">
                            <Input
                              type="number"
                              min="0"
                              step="1000"
                              value={it.unitPrice || ""}
                              placeholder="0"
                              onFocus={(e) => e.currentTarget.select()}
                              onChange={(e) =>
                                handleUpdateItemPrice(idx, Number(e.target.value) || 0)
                              }
                              className="h-8 w-20 px-1.5 text-right text-xs tabular-nums"
                            />
                            <span className="font-medium text-muted-foreground">đ</span>
                          </div>
                        </TableCell>
                        {/* Số lượng */}
                        <TableCell className="px-2 py-2">
                          <div className="mx-auto flex w-fit items-center rounded-md border border-input bg-background">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleUpdateItemQty(idx, it.quantity - 1)}
                              className="h-7 w-7 rounded-r-none text-muted-foreground"
                            >
                              <Minus className="h-3 w-3" />
                            </Button>
                            <Input
                              type="number"
                              min="1"
                              value={it.quantity}
                              onChange={(e) =>
                                handleUpdateItemQty(idx, Math.max(1, Number(e.target.value) || 1))
                              }
                              className="h-7 w-8 border-0 px-0 text-center text-xs font-medium tabular-nums shadow-none focus-visible:ring-0"
                            />
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleUpdateItemQty(idx, it.quantity + 1)}
                              className="h-7 w-7 rounded-l-none text-muted-foreground"
                            >
                              <Plus className="h-3 w-3" />
                            </Button>
                          </div>
                        </TableCell>
                        {/* Thành tiền */}
                        <TableCell className="px-2 py-2 text-right text-xs font-medium tabular-nums text-foreground">
                          {it.totalPrice.toLocaleString("vi-VN")} đ
                        </TableCell>
                        {/* Đổi mẫu / Xóa */}
                        <TableCell className="px-1 py-2">
                          <div className="flex items-center justify-end space-x-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Đổi mẫu mã"
                              className="h-7 w-7 text-muted-foreground hover:text-foreground"
                            >
                              <RotateCw className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="outline"
                              size="icon"
                              onClick={() => handleRemoveItem(idx)}
                              title="Xóa sản phẩm"
                              className="h-7 w-7 border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Card>

            {/* 3 BOTTOM FINANCIALS BLOCKS: GIÁ TRỊ ĐƠN HÀNG, THANH TOÁN, GHI CHÚ */}
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {/* BLOCK 1: GIÁ TRỊ ĐƠN HÀNG */}
              <Card className="space-y-2.5 border-0 p-3.5 shadow-none">
                <div className="flex items-center justify-between border-b pb-2">
                  <h4 className="text-[13px] font-medium text-foreground">Giá trị đơn hàng</h4>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground"
                  >
                    <MoreVertical className="h-3.5 w-3.5" />
                  </Button>
                </div>

                <div className="flex items-center space-x-4 text-xs text-muted-foreground">
                  <div className="flex items-center space-x-1.5">
                    <Checkbox
                      id="free-shipping"
                      checked={isFreeShipping}
                      onCheckedChange={(v) => setIsFreeShipping(v === true)}
                    />
                    <Label htmlFor="free-shipping" className="cursor-pointer text-xs font-normal">
                      Miễn phí giao hàng
                    </Label>
                  </div>
                  <div className="flex items-center space-x-1.5">
                    <Checkbox
                      id="only-return-fee"
                      checked={onlyChargeReturnFee}
                      onCheckedChange={(v) => setOnlyChargeReturnFee(v === true)}
                    />
                    <Label htmlFor="only-return-fee" className="cursor-pointer text-xs font-normal">
                      Chỉ thu phí nếu hoàn
                    </Label>
                  </div>
                </div>

                <div className="space-y-1.5 pt-1 text-xs">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Tổng khối lượng đơn hàng:</span>
                    <div className="flex items-center space-x-1">
                      <span className="font-medium tabular-nums text-foreground">
                        {totalWeightGrams.toLocaleString("vi-VN")}
                      </span>
                      <span>(g)</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Giảm giá:</span>
                    <div className="flex items-center space-x-1">
                      <Input
                        type="number"
                        value={discount || ""}
                        placeholder="0"
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                        className="h-8 w-24 px-1.5 text-right text-xs tabular-nums"
                      />
                      <span>đ</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Phí vận chuyển:</span>
                    <div className="flex items-center space-x-1">
                      <Input
                        type="number"
                        disabled={isFreeShipping}
                        value={isFreeShipping ? "" : shippingFee || ""}
                        placeholder="0"
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => setShippingFee(Number(e.target.value) || 0)}
                        className="h-8 w-24 px-1.5 text-right text-xs tabular-nums"
                      />
                      <span>đ</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Phụ thu:</span>
                    <div className="flex items-center space-x-1">
                      <Input
                        type="number"
                        value={surcharge || ""}
                        placeholder="0"
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => setSurcharge(Number(e.target.value) || 0)}
                        className="h-8 w-24 px-1.5 text-right text-xs tabular-nums"
                      />
                      <span>đ</span>
                    </div>
                  </div>

                </div>
              </Card>

              {/* BLOCK 2 & 3: THANH TOÁN & GHI CHÚ */}
              <div className="space-y-3.5">
                {/* THANH TOÁN */}
                <Card className="space-y-2.5 border-0 p-3.5 shadow-none">
                  <div className="flex items-center justify-between border-b pb-2">
                    <h4 className="text-[13px] font-medium text-foreground">Thanh toán</h4>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground"
                    >
                      <MoreVertical className="h-3.5 w-3.5" />
                    </Button>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>Tiền chuyển khoản:</span>
                      <div className="flex items-center space-x-1">
                        <Input
                          type="number"
                          value={transferAmount || ""}
                          placeholder="0"
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => setTransferAmount(Number(e.target.value) || 0)}
                          className="h-8 w-24 px-1.5 text-right text-xs tabular-nums"
                        />
                        <span>đ</span>
                      </div>
                    </div>

                    <div
                      className={`flex items-center justify-between rounded-lg border p-2.5 ${
                        paymentSummary.kind === "paid"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : paymentSummary.kind === "overpaid"
                            ? "border-destructive/30 bg-destructive/10 text-destructive"
                            : "border-blue-200 bg-blue-50 text-blue-700"
                      }`}
                    >
                      <div className="flex items-center space-x-1.5 text-xs font-medium">
                        <span
                          className={`flex h-3.5 w-3.5 items-center justify-center rounded-full text-[10px] text-white ${
                            paymentSummary.kind === "paid"
                              ? "bg-emerald-600"
                              : paymentSummary.kind === "overpaid"
                                ? "bg-destructive"
                                : "bg-[#0071E3]"
                          }`}
                        >
                          {paymentSummary.kind === "overpaid" ? "!" : "✓"}
                        </span>
                        <span>{paymentSummary.label}</span>
                      </div>
                      <span className="text-xs font-semibold tabular-nums">
                        {paymentSummary.amount.toLocaleString("vi-VN")} đ
                      </span>
                    </div>
                  </div>
                </Card>

                {/* GHI CHÚ */}
                <Card className="space-y-2 border-0 p-3.5 shadow-none">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[13px] font-medium text-foreground">Ghi chú</h4>
                  </div>

                  {/* Subtabs: Nội bộ | Để in | Trao đổi */}
                  <Tabs
                    value={noteTab}
                    onValueChange={(v) => setNoteTab(v as "INTERNAL" | "PRINT" | "CHAT")}
                  >
                    <TabsList className="w-full">
                      <TabsTrigger value="INTERNAL" className="flex-1 text-[13px]">
                        Nội bộ
                      </TabsTrigger>
                      <TabsTrigger value="PRINT" className="flex-1 text-[13px]">
                        Để in
                      </TabsTrigger>
                      <TabsTrigger value="CHAT" className="flex-1 text-[13px]">
                        Trao đổi
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>

                  {noteTab === "INTERNAL" && (
                    <textarea
                      rows={2}
                      value={internalNote}
                      onChange={(e) => setInternalNote(e.target.value)}
                      placeholder="Viết ghi chú nội bộ hoặc /shortcut..."
                      className="flex min-h-[60px] w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    />
                  )}

                  {noteTab === "PRINT" && (
                    <textarea
                      rows={2}
                      value={printNote}
                      onChange={(e) => setPrintNote(e.target.value)}
                      placeholder="Viết ghi chú in trên hóa đơn / gói hàng..."
                      className="flex min-h-[60px] w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    />
                  )}

                  {noteTab === "CHAT" && (
                    <textarea
                      rows={2}
                      value={chatNote}
                      onChange={(e) => setChatNote(e.target.value)}
                      placeholder="Ghi chú trao đổi với nhân viên khác..."
                      className="flex min-h-[60px] w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    />
                  )}

                  {/* Ly do huy (nhu Poscake): CancelOrderModal luu ly do vao
                      internalNote dang "Huy don: <ly do>" — boc ra hien rieng
                      khi don da huy. */}
                  {status === "CANCELLED" &&
                    (() => {
                      const m = (internalNote || "").match(/Hủy đơn:\s*(.+)$/);
                      const reason = m ? m[1].trim() : "";
                      return reason ? (
                        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-[13px]">
                          <span className="font-medium text-destructive">Lý do hủy: </span>
                          <span className="text-destructive">{reason}</span>
                        </div>
                      ) : null;
                    })()}

                  <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                    <Button variant="outline" size="sm" className="h-9 text-[13px]">
                      <Plus className="h-3 w-3" />
                      <span>Tải lên</span>
                    </Button>
                    <span>Dùng / để chọn câu nhanh</span>
                  </div>
                </Card>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: CUSTOMER, SHIPPING, LOGISTICS (4 cols) */}
          <div className="space-y-3.5 lg:col-span-4">
            {/* Thoi gian + nguon gon 1 dong */}
            <Card className="border-0 px-3.5 py-2.5 text-[13px] shadow-none">
              <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                <Calendar className="h-3.5 w-3.5 shrink-0" />
                <span className="shrink-0 font-medium tabular-nums text-foreground">{createdAtStr}</span>
                {sourceDisplay && (
                  <>
                    <span aria-hidden="true">·</span>
                    {isLandi ? (
                      <span
                        className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-[#F97316] text-[10px] font-bold leading-none text-white"
                        title="Đơn từ Landi giavikinhmon"
                        aria-label="Đơn từ Landi giavikinhmon"
                      >
                        L
                      </span>
                    ) : careChannel?.avatar ? (
                      <img
                        src={careChannel.avatar}
                        alt=""
                        className="h-5 w-5 shrink-0 rounded-full object-cover"
                      />
                    ) : null}
                    <span className="truncate">{sourceDisplay}</span>
                  </>
                )}
              </div>
            </Card>

            {/* Khach hang + nhan hang gon: ten/SDT/dia chi chi hien 1 lan */}
            <Card className="space-y-3 border-0 p-3.5 shadow-none">
              <div className="flex items-center gap-2">
                <CustomerAvatar
                  name={customerName}
                  avatar={order.customerAvatar}
                  customerId={order.customerId}
                  sizeClassName="w-8 h-8"
                  showBadge={false}
                />
                <h4 className="text-[13px] font-semibold text-foreground">
                  Khách hàng &amp; nhận hàng
                </h4>
                <button
                  type="button"
                  onClick={() => setShowMoreInfo((v) => !v)}
                  className="ml-auto flex shrink-0 items-center gap-0.5 text-xs font-medium text-[#0071E3]"
                  aria-expanded={showMoreInfo}
                >
                  Thông tin thêm
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showMoreInfo ? "rotate-180" : ""}`} />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[13px]">
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="customer-name" className="text-xs font-medium text-muted-foreground">
                    Tên khách
                  </Label>
                  <Input
                    id="customer-name"
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Tên khách hàng"
                    className="h-10 min-w-0 text-[13px] font-medium"
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="customer-phone" className="truncate text-xs font-medium text-muted-foreground">
                      Số điện thoại{carrierSimBadge ? ` · ${carrierSimBadge}` : ""}
                    </Label>
                    {customerPhone && (
                      <button
                        type="button"
                        onClick={handleCopyPhone}
                        className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#0071E3]"
                      >
                        {copiedPhone ? <Check className="h-3 w-3 text-green-600" /> : <Copy className="h-3 w-3" />}
                        {copiedPhone ? "Đã chép" : "Sao chép"}
                      </button>
                    )}
                  </div>
                  <Input
                    id="customer-phone"
                    type="text"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="Số điện thoại"
                    className="h-10 min-w-0 text-[13px] font-medium tabular-nums"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-xs font-medium text-muted-foreground">
                  Địa chỉ giao hàng
                </div>
                {addressPickerOpen ? (
                  <div className="rounded-lg border border-[#D2D2D7] p-2.5">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">Sửa địa chỉ</span>
                      <button
                        type="button"
                        onClick={() => setAddressPickerOpen(false)}
                        className="text-xs font-medium text-[#0071E3]"
                      >
                        Thu gọn
                      </button>
                    </div>
                    <AddressPicker
                      key={`edit-${orderConversation?.id || "no-conv"}-${order.customerId}-${order.id}`}
                      compact
                      value={addressValue}
                      onChange={handleAddressChange}
                      onAddressFocus={openAddressCandidates}
                      onAdminPickerOpen={() => setShowAddressCandidates(false)}
                    />
                    {renderAddressCandidates(false)}
                  </div>
                ) : (
                  renderAddressSummary(() => {
                    setAddressPickerOpen(true);
                    openAddressCandidates();
                  }, "Sửa")
                )}
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 text-[13px] text-foreground">
                <span>Người nhận khác</span>
                <input
                  type="checkbox"
                  checked={receiverDifferent}
                  onChange={(e) => setReceiverDifferent(e.target.checked)}
                  className="h-4 w-4 accent-[#0071E3]"
                />
              </label>
              {receiverDifferent && (
                <div className="grid grid-cols-2 gap-2 text-[13px]">
                  <div className="min-w-0 space-y-1">
                    <Label htmlFor="receiver-name" className="text-xs font-medium text-muted-foreground">
                      Tên người nhận
                    </Label>
                    <Input
                      id="receiver-name"
                      type="text"
                      value={receiverName}
                      onChange={(e) => setReceiverName(e.target.value)}
                      placeholder="Tên người nhận"
                      className="h-10 min-w-0 text-[13px] font-medium"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <Label htmlFor="receiver-phone" className="text-xs font-medium text-muted-foreground">
                      SĐT người nhận
                    </Label>
                    <Input
                      id="receiver-phone"
                      type="text"
                      value={receiverPhone}
                      onChange={(e) => setReceiverPhone(e.target.value)}
                      placeholder="SĐT người nhận"
                      className="h-10 min-w-0 text-[13px] font-medium tabular-nums"
                    />
                  </div>
                </div>
              )}

              {showMoreInfo && renderMoreInfo("desktop")}
            </Card>

            {/* 4. VẬN CHUYỂN */}
            <Card className="space-y-2.5 border-0 p-3.5 shadow-none">
              <div className="flex items-center justify-between border-b pb-2">
                <h4 className="text-[13px] font-medium text-foreground">Vận chuyển</h4>
                <Select
                  value={carrierProvider || "NONE"}
                  onValueChange={(v) => setCarrierProvider(v === "NONE" ? "" : (v as CarrierProvider))}
                >
                  <SelectTrigger className="h-10 w-[210px] text-[13px] font-medium">
                    <SelectValue placeholder="Chưa chọn hãng vận chuyển" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">— Chưa chọn hãng vận chuyển —</SelectItem>
                    <SelectItem value="GHN">Giao Hàng Nhanh (GHN)</SelectItem>
                    <SelectItem value="GHTK">Giao Hàng Tiết Kiệm (GHTK)</SelectItem>
                    <SelectItem value="SPX">Shopee Xpress (SPX)</SelectItem>
                    <SelectItem value="VIETTEL_POST">Viettel Post</SelectItem>
                    <SelectItem value="JT_EXPRESS">J&T Express</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Kích thước:</span>
                <span className="tabular-nums font-medium text-foreground">0 x 0 x 0 (cm)</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[13px]">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="tracking-code" className="text-xs font-medium text-muted-foreground">
                      Mã vận đơn
                    </Label>
                    {carrierTrackingCode.trim() ? (
                      <button
                        type="button"
                        onClick={handleCopyTrackingCode}
                        title="Sao chép mã vận đơn"
                        className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        {copiedTracking ? (
                          <>
                            <Check className="h-3 w-3 text-green-600" /> Đã chép
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" /> Sao chép
                          </>
                        )}
                      </button>
                    ) : null}
                  </div>
                  <Input
                    id="tracking-code"
                    type="text"
                    value={carrierTrackingCode}
                    onChange={(e) => setCarrierTrackingCode(e.target.value)}
                    placeholder="Mã vận đơn ĐVVC..."
                    className="h-10 tabular-nums text-[13px]"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="carrier-fee" className="text-xs font-medium text-muted-foreground">
                    Phí vận chuyển
                  </Label>
                  <Input
                    id="carrier-fee"
                    type="number"
                    value={carrierFee || ""}
                    placeholder="0"
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setCarrierFee(Number(e.target.value) || 0)}
                    className="h-10 text-right text-[13px] font-medium tabular-nums"
                  />
                </div>
              </div>
              {carrierProvider === "SPX" && (
                <div className="space-y-2 pt-1">
                  {spxStatusText && (
                    <p className="text-xs text-muted-foreground">
                      Trạng thái SPX:{" "}
                      <span className="font-medium text-foreground">{spxStatusText}</span>
                      {safeHttpsUrl(spxTrackingLink) && (
                        <>
                          {" · "}
                          <a
                            href={safeHttpsUrl(spxTrackingLink) || undefined}
                            target="_blank"
                            rel="noreferrer"
                            className="text-blue-600"
                          >
                            Mở link tra cứu
                          </a>
                        </>
                      )}
                    </p>
                  )}
                  <label className="flex items-start gap-2 text-[13px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={spxMutualCheck}
                      onChange={(e) => setSpxMutualCheck(e.target.checked)}
                      disabled={!!carrierTrackingCode || !!spxBusy}
                      className="mt-0.5"
                    />
                    <span>
                      Đồng kiểm SPX — cho khách xem hàng, không cho thử
                      {carrierTrackingCode
                        ? " (đã ghi trên vận đơn, không sửa từ đây)"
                        : " (mặc định bật; bỏ chọn để tắt)"}
                      <span className="block text-xs text-muted-foreground">
                        Khách kiểm ngoại quan/số lượng, không mở seal, không
                        dùng/thử. Phí đồng kiểm (nếu SPX tính) hiện đúng số
                        SPX trả về khi tính phí/tạo vận đơn.
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-[13px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={
                        carrierTrackingCode
                          ? spxPartialDelivery
                          : spxPartialDelivery &&
                            items.reduce(
                              (sum, item) =>
                                sum +
                                (Number(item.quantity) > 0
                                  ? Number(item.quantity)
                                  : 0),
                              0
                            ) >
                              1
                      }
                      onChange={(e) => setSpxPartialDelivery(e.target.checked)}
                      disabled={
                        !!spxBusy ||
                        (!carrierTrackingCode &&
                          items.reduce(
                            (sum, item) =>
                              sum +
                              (Number(item.quantity) > 0
                                ? Number(item.quantity)
                                : 0),
                            0
                          ) <=
                            1)
                      }
                      className="mt-0.5"
                    />
                    <span>
                      Giao một phần SPX — khách nhận một phần, phần còn lại hoàn về
                      {carrierTrackingCode
                        ? " (đổi lựa chọn rồi bấm Cập nhật giao một phần; chỉ sửa được trước khi bưu tá lấy hàng)"
                        : items.reduce(
                              (sum, item) =>
                                sum +
                                (Number(item.quantity) > 0
                                  ? Number(item.quantity)
                                  : 0),
                              0
                            ) <= 1
                          ? " (đơn chỉ có 1 sản phẩm nên tự tắt; đơn vẫn đẩy bình thường)"
                          : " (mặc định bật; bỏ chọn để tắt khi tạo vận đơn)"}
                      <span className="block text-xs text-muted-foreground">
                        Chỉ đơn nhiều hơn 1 sản phẩm. Khách kiểm đếm, chọn phần
                        muốn nhận, không mở seal/dùng thử. Bưu tá gọi anh
                        xác nhận, anh điều chỉnh COD trong vòng 5 phút sau
                        cuộc gọi. Phí giao một phần (nếu SPX tính) hiện đúng
                        số SPX trả về khi tính phí/tạo vận đơn.
                      </span>
                    </span>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleSpx("fee")}
                      disabled={!!spxBusy}
                      className="text-[13px]"
                    >
                      Tính phí SPX
                    </Button>
                    {!carrierTrackingCode && (
                      <Button
                        size="sm"
                        onClick={() => handleSpx("create")}
                        disabled={!!spxBusy}
                      className="text-[13px]"
                      >
                        Tạo vận đơn SPX
                      </Button>
                    )}
                    {carrierTrackingCode && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleSpx("track")}
                          disabled={!!spxBusy}
                      className="text-[13px]"
                        >
                          Xem hành trình
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleSpx("update-partial")}
                          disabled={!!spxBusy}
                          className="text-[13px]"
                        >
                          Cập nhật giao một phần
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleSpx("waybill")}
                          disabled={!!spxBusy}
                      className="text-[13px]"
                        >
                          Xem vận đơn SPX
                        </Button>
                        {onPrintSpxLabel && status !== "CANCELLED" && status !== "RETURNED" && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onPrintSpxLabel(order)}
                          >
                            <Printer className="h-4 w-4" /> <span className="text-[13px]">In nhãn SPX</span>
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleSpx("update", { codAmount })}
                          disabled={!!spxBusy}
                      className="text-[13px]"
                        >
                          Đồng bộ COD sang SPX
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleSpx("cancel")}
                          disabled={!!spxBusy}
                          className="border-destructive/30 text-[13px] text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          Hủy vận đơn
                        </Button>
                      </>
                    )}
                  </div>
                  {spxBusy && <p className="text-xs text-muted-foreground">Đang {spxBusy}...</p>}
                  {spxMessage && (
                    <p
                      className={cn(
                        "text-xs",
                        spxMessage.ok ? "text-emerald-700" : "text-destructive"
                      )}
                    >
                      {spxMessage.text}
                    </p>
                  )}
                  {spxTimeline && spxTimeline.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {spxTimeline.map((t: any, i: number) => (
                        <p key={i} className="text-xs text-muted-foreground">
                          {t.tracking_time
                            ? new Date(t.tracking_time * 1000).toLocaleString("vi-VN")
                            : ""}{" "}
                          — {t.tracking_desc}
                          {t.tracking_branch_name ? ` (${t.tracking_branch_name})` : ""}
                        </p>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Tạo vận đơn dùng thông tin đơn đã lưu — nếu vừa sửa hàng hóa hay cân nặng thì
                    bấm Lưu trước.
                  </p>
                </div>
              )}
            </Card>
          </div>
        </div>

        {/* 3. BOTTOM ACTION BAR (PANCAKE STYLE) — chi hien tren desktop */}
        <div className="flex shrink-0 items-center justify-between border-t bg-background px-4 py-3 max-md:hidden">
          {/* Left: Tien can thu + COD (kieu Poscake: 2 dong) */}
          <div className="leading-tight">
            <div className="text-[13px] font-medium tabular-nums text-foreground">
              Tiền cần thu: {totalAmount.toLocaleString("vi-VN")} đ
            </div>
            <div className="text-[13px] font-medium tabular-nums text-destructive">
              COD: {codAmount.toLocaleString("vi-VN")} đ
            </div>
          </div>

          {/* Right: Trạng thái, Chưa in, In (F4), Lưu (F2) */}
          <div className="flex items-center space-x-2.5">
            {/* Status Select Button: dang NHAT (nen soft + chu fg + vien fg/20),
                mo menu bang HoverDropdownMenu: hover la mo, bam la ghim. */}
            <HoverDropdownMenu
              align="end"
              contentClassName="w-44"
              trigger={
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(
                    "h-9 px-4 text-[13px]",
                    STATUS_SOFT[status] || "border-input text-foreground"
                  )}
                >
                  <span>Trạng thái: {STATUS_LABEL_FULL[status] || status}</span>
                  <ChevronDown className="h-3.5 w-3.5" />
                </Button>
              }
            >
              {[
                { key: "NEW", label: "Mới" },
                { key: "CONFIRMED", label: "Đã xác nhận" },
                { key: "PACKING", label: "Đang đóng hàng" },
                { key: "SHIPPED", label: "Đã gửi hàng" },
                { key: "DELIVERED", label: "Đã nhận" },
                { key: "RETURNING", label: "Đang hoàn hàng" },
                { key: "PARTIAL_RETURN", label: "Hoàn 1 phần" },
                { key: "RETURNED", label: "Đã hoàn hàng" },
              ].map((s) => (
                <DropdownMenuItem
                  key={s.key}
                  onClick={() => setStatus(s.key as OrderStatus)}
                  className="flex items-center justify-between text-[13px] font-medium"
                >
                  <span>{s.label}</span>
                  {status === s.key && <Check className="h-3.5 w-3.5" />}
                </DropdownMenuItem>
              ))}
            </HoverDropdownMenu>

            {/* Chưa in / Đã in */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsPrinted(!isPrinted)}
              className="h-9 px-4 text-[13px]"
            >
              {isPrinted ? "Đã in" : "Chưa in"}
            </Button>

            {/* In đơn (F4): in nhãn vận đơn SPX theo mẫu Pancake.
                Đơn đã hủy/trả thì ẩn — mã vận đơn đã hủy ở SPX. */}
            {status !== "CANCELLED" && status !== "RETURNED" && (
              <Button
                variant="outline"
                size="sm"
                onClick={handlePrintOrder}
                className="h-9 px-4 text-[13px]"
              >
                <Printer className="h-4 w-4" />
                <span>In đơn (F4)</span>
              </Button>
            )}

            {/* Hủy đơn (chỉ khi đơn đang chờ lấy hàng) */}
            {canCancelOrder(status) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowCancelModal(true)}
                className="h-9 border-destructive/30 px-4 text-[13px] text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
                <span>Hủy đơn</span>
              </Button>
            )}

            {/* Lưu (F2) */}
            <Button
              size="sm"
              onClick={handleSave}
              disabled={isSaving}
              className="h-9 px-4 text-[13px]"
            >
              <Save className="h-4 w-4" />
              <span>{isSaving ? "Đang lưu..." : "Lưu (F2)"}</span>
            </Button>
          </div>
        </div>
      </DialogContent>

      {/* Modal xác nhận hủy đơn */}
      {showCancelModal && order && (
        <CancelOrderModal
          order={order}
          onClose={() => setShowCancelModal(false)}
          onDone={() => {
            setShowCancelModal(false);
            onClose();
          }}
        />
      )}
    </Dialog>
  );
}
