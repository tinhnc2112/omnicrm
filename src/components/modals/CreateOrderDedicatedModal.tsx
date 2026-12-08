"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  X,
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  Sparkles,
  Building2,
  Truck,
  CheckCircle2,
  BadgePercent,
  User,
  Phone,
  FileText,
  Printer,
  ChevronLeft,
  ChevronRight,
  Menu,
  Warehouse,
  Store,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import {
  AddressPicker,
  AddressCandidateList,
  addressPickerValueFromParsed,
  addressPickerValueFromParts,
  buildFullAddress,
  EMPTY_ADDRESS,
  hasAddressPickerValue,
  type AddressPickerValue,
} from "@/components/orders/AddressPicker";
import { extractAddressCandidates } from "@/lib/addressCandidates";
import {
  formatAddressCandidateTime,
  type AddressCandidate,
} from "@/lib/addressCandidateTypes";
import { CarrierProvider, Customer, Order, OrderItem, ProductVariant } from "@/types";
import { HoverDropdownMenu } from "@/components/ui/hover-dropdown-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { getOrderPaymentSummary } from "@/lib/orderPayment";

interface CreateOrderDedicatedModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOrderCreated?: (order: Order) => void;
  // Khach de dien san (vd khach cua hoi thoai dang mo khi mo modal tu
  // khung chat tren dien thoai). Khong truyen thi de trong, khong dung
  // ten/SDT gia mac dinh.
  customer?: Partial<Customer> | null;
  // Hội thoại đang mở để nhận diện địa chỉ khách đã gửi. Không truyền
  // thì modal tự lấy hội thoại đang chọn nếu khớp khách.
  conversationId?: string;
}

export function CreateOrderDedicatedModal({
  isOpen,
  onClose,
  onOrderCreated,
  customer,
  conversationId,
}: CreateOrderDedicatedModalProps) {
  const { products, warehouses, channels, submitCreateOrder, draftOrder, setDraftField, addOrderItem, updateOrderItemQty, updateOrderItemPrice, removeOrderItem, customers, conversations, selectedConversationId, messages, ordersById, fetchConversationMessages, fetchOrdersPage, fetchProducts, fetchWarehouses } = useCrmStore(
    useShallow((s) => ({ products: s.products, warehouses: s.warehouses, channels: s.channels, submitCreateOrder: s.submitCreateOrder, draftOrder: s.draftOrder, setDraftField: s.setDraftField, addOrderItem: s.addOrderItem, updateOrderItemQty: s.updateOrderItemQty, updateOrderItemPrice: s.updateOrderItemPrice, removeOrderItem: s.removeOrderItem, customers: s.customers, conversations: s.conversations, selectedConversationId: s.selectedConversationId, messages: s.messages, ordersById: s.ordersById, fetchConversationMessages: s.fetchConversationMessages, fetchOrdersPage: s.fetchOrdersPage, fetchProducts: s.fetchProducts, fetchWarehouses: s.fetchWarehouses }))
  );

  const orders = useMemo(() => Object.values(ordersById), [ordersById]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  // Dia chi giao hang: 1 gia tri picker (che do dia gioi + tinh/
  // huyen/xa + so nha/duong/thon xom), thay cho 4 o nhap tay roi rac.
  const [addr, setAddr] = useState<AddressPickerValue>(EMPTY_ADDRESS);
  const [addrSource, setAddrSource] = useState<
    "empty" | "message" | "profile" | "order" | "manual"
  >("empty");
  const [addrCandidateId, setAddrCandidateId] = useState("");
  const [showAddressCandidates, setShowAddressCandidates] = useState(false);
  const addrTouchedRef = useRef(false);
  const [searchProduct, setSearchProduct] = useState("");
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // ---------- Trang thai rieng cho giao dien mobile kieu Pancake ----------
  // Picker san pham mo san khi mo modal (03/12: mac dinh dong lam user
  // tuong len don tren dien thoai khong co san pham — the "San pham" chi
  // hien "So mau ma: 0" trong khi desktop hien ngay danh sach chip).
  const [mobileProductPickerOpen, setMobileProductPickerOpen] = useState(true);
  const [mobilePayEditOpen, setMobilePayEditOpen] = useState(false);
  const [mobileShipEditOpen, setMobileShipEditOpen] = useState(false);
  const [mobileNoteOpen, setMobileNoteOpen] = useState(false);

  const activeConversation = useMemo(() => {
    if (conversationId) {
      return conversations.find((c) => c.id === conversationId) || null;
    }
    const selected = conversations.find((c) => c.id === selectedConversationId);
    if (selected && (!customer?.id || selected.customerId === customer.id)) return selected;
    return customer?.id
      ? conversations.find((c) => c.customerId === customer.id) || null
      : null;
  }, [conversationId, conversations, selectedConversationId, customer?.id]);
  const addressCandidates = useMemo(
    () =>
      extractAddressCandidates(
        activeConversation ? messages[activeConversation.id] || [] : [],
        5
      ),
    [activeConversation?.id, messages]
  );
  const openNewOrder = useMemo(() => {
    const phone = (customer?.phone || "").replace(/\D/g, "").slice(-9);
    return (
      (orders || [])
        .filter((o) => {
          if (o.status !== "NEW") return false;
          if (customer?.id && o.customerId === customer.id) return true;
          return !!phone && (o.customerPhone || "").replace(/\D/g, "").slice(-9) === phone;
        })
        .sort(
          (a, b) =>
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        )[0] || null
    );
  }, [orders, customer?.id, customer?.phone]);
  const savedOrderAddress = useMemo(() => {
    if (!openNewOrder) return EMPTY_ADDRESS;
    const value = addressPickerValueFromParts({
      province: openNewOrder.province,
      district: openNewOrder.district,
      ward: openNewOrder.ward,
      detail: openNewOrder.detailAddress,
    });
    if (hasAddressPickerValue(value)) return value;
    const full = (openNewOrder.customerAddress || openNewOrder.fullAddress || "").trim();
    return full ? { ...EMPTY_ADDRESS, detail: full } : EMPTY_ADDRESS;
  }, [openNewOrder]);
  const profileAddress = useMemo(
    () =>
      addressPickerValueFromParts({
        province: customer?.province,
        district: customer?.district,
        ward: customer?.ward,
        detail: customer?.detailAddress,
      }),
    [customer?.province, customer?.district, customer?.ward, customer?.detailAddress]
  );
  const selectedAddressCandidate =
    addressCandidates.find((c) => c.id === addrCandidateId) ||
    (addrSource === "message" ? addressCandidates[0] : undefined);

  const handleAddrChange = (value: AddressPickerValue) => {
    addrTouchedRef.current = true;
    setAddr(value);
    setAddrSource("manual");
    setAddrCandidateId("");
  };
  const applyAddressCandidate = (candidate: AddressCandidate) => {
    addrTouchedRef.current = true;
    setAddr(addressPickerValueFromParsed(candidate));
    setAddrSource("message");
    setAddrCandidateId(candidate.id);
    setShowAddressCandidates(false);
  };
  const renderAddressSource = () => (
    <div className="mb-1.5 text-xs text-[#6E6E73]">
      {addrSource === "message" && selectedAddressCandidate
        ? `Đã tự nhận địa chỉ khách gửi${selectedAddressCandidate.sentAt ? ` · ${formatAddressCandidateTime(selectedAddressCandidate.sentAt)}` : ""}. Bấm vào địa chỉ để chọn địa chỉ khác.`
        : addrSource === "order"
          ? "Đang giữ địa chỉ đã lưu trên đơn NEW. Bấm vào địa chỉ để xem/chọn địa chỉ khách gửi."
          : addrSource === "profile"
            ? "Chưa nhận diện được địa chỉ trong tin nhắn — đang dùng địa chỉ hồ sơ."
            : addrSource === "manual"
              ? "Đã sửa tay địa chỉ của đơn này."
              : "Bấm vào địa chỉ để nhận diện địa chỉ khách đã gửi."}
    </div>
  );
  const renderAddressCandidates = () =>
    showAddressCandidates ? (
      <div className="mt-2">
        <AddressCandidateList
          candidates={addressCandidates}
          selectedFullText={buildFullAddress(addr)}
          selectedCandidateId={addrCandidateId}
          onSelect={applyAddressCandidate}
        />
      </div>
    ) : null;

  // Dien san khach moi khi mo modal (khong de lai ten/SDT cua khach
  // truoc, khong dung du lieu gia). Chi dong bo khi mo modal hoac doi
  // khach (customer.id) de khong ghi de phan nguoi dung dang sua.
  useEffect(() => {
    if (!isOpen) return;
    setCustomerName(customer?.name || "");
    setCustomerPhone(customer?.phone || "");
    addrTouchedRef.current = false;
    setShowAddressCandidates(false);
    if (hasAddressPickerValue(savedOrderAddress)) {
      setAddr(savedOrderAddress);
      setAddrSource("order");
      setAddrCandidateId("");
    } else if (addressCandidates[0]) {
      setAddr(addressPickerValueFromParsed(addressCandidates[0]));
      setAddrSource("message");
      setAddrCandidateId(addressCandidates[0].id);
    } else if (hasAddressPickerValue(profileAddress)) {
      setAddr(profileAddress);
      setAddrSource("profile");
      setAddrCandidateId("");
    } else {
      setAddr(EMPTY_ADDRESS);
      setAddrSource("empty");
      setAddrCandidateId("");
    }
    if (activeConversation?.id) void fetchConversationMessages(activeConversation.id);
    void fetchOrdersPage(
        { page: 1, pageSize: 50, q: customer?.phone || customer?.name },
        { mergeOnly: true }
      );
    // Chỉ khởi tạo khi mở modal/đổi khách-hội thoại; dữ liệu tải chậm
    // được effect dưới bổ sung mà không ghi đè phần đã sửa tay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, customer?.id, activeConversation?.id]);

  useEffect(() => {
    if (!isOpen || addrTouchedRef.current) return;
    if (hasAddressPickerValue(savedOrderAddress) && addrSource !== "order") {
      setAddr(savedOrderAddress);
      setAddrSource("order");
      setAddrCandidateId("");
      return;
    }
    if (
      !hasAddressPickerValue(savedOrderAddress) &&
      addressCandidates[0] &&
      (addrSource === "empty" || addrSource === "profile")
    ) {
      setAddr(addressPickerValueFromParsed(addressCandidates[0]));
      setAddrSource("message");
      setAddrCandidateId(addressCandidates[0].id);
      return;
    }
    if (
      !hasAddressPickerValue(savedOrderAddress) &&
      addrSource === "empty" &&
      hasAddressPickerValue(profileAddress)
    ) {
      setAddr(profileAddress);
      setAddrSource("profile");
    }
  }, [isOpen, savedOrderAddress, addressCandidates, profileAddress, addrSource]);

  // Modal tu tai san pham + kho khi mo (trang Hoi thoai khong tai 2 thu
  // nay san nen khong tai thi modal se trong). Neu chua chon kho thi lay
  // kho mac dinh.
  useEffect(() => {
    if (!isOpen) return;
    if (products.length === 0) void fetchProducts();
    if (warehouses.length === 0) void fetchWarehouses();
  }, [isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    if (warehouses.length > 0 && !warehouses.some((w) => w.id === draftOrder.warehouseId)) {
      const def = warehouses.find((w) => w.isDefault) || warehouses[0];
      if (def) setDraftField("warehouseId", def.id);
    }
  }, [isOpen, warehouses, draftOrder.warehouseId]);

  if (!isOpen) return null;

  const subtotal = draftOrder.items.reduce((acc, it) => acc + it.totalPrice, 0);
  const effectiveShipping = draftOrder.isFreeShipping ? 0 : draftOrder.shippingFee;
  const totalAmount = Math.max(0, subtotal + effectiveShipping - draftOrder.discount);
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

  const carrierList: { id: CarrierProvider; label: string; fee: string; eta: string }[] = [
    { id: "GHN", label: "Giao Hàng Nhanh", fee: "22.000₫", eta: "Giao ngày mai" },
    { id: "GHTK", label: "Giao Hàng Tiết Kiệm", fee: "24.000₫", eta: "1-2 ngày" },
    { id: "SPX", label: "Shopee Xpress", fee: "19.000₫", eta: "Giao ngày mai" },
    { id: "VIETTEL_POST", label: "Viettel Post", fee: "25.000₫", eta: "2 ngày" },
    { id: "JT_EXPRESS", label: "J&T Express", fee: "23.000₫", eta: "1-2 ngày" },
  ];

  const handleCreate = async () => {
    if (isSubmitting) return;
    if (!customerName.trim() && !customerPhone.trim()) {
      alert("Vui lòng nhập tên khách hàng hoặc số điện thoại");
      return;
    }
    // Truyen thong tin khach trong modal vao lenh tao don. Truoc day
    // modal goi submitCreateOrder() khong doi so nen toan bo ten/SDT/
    // dia chi nguoi dung nhap deu bi bo qua (don lay khach mac dinh tu
    // hoi thoai). Chi truyen truong co gia tri, truong trong de store
    // lay mac dinh tu khach cua hoi thoai.
    const override: Partial<Customer> = {};
    const n = customerName.trim();
    if (n) override.name = n;
    const p = customerPhone.trim();
    if (p) override.phone = p;
    // Draft địa chỉ của đơn luôn được gửi rõ ràng, kể cả khi trống,
    // để server không lấy địa chỉ hồ sơ cũ thay vào.
    override.detailAddress = addr.detail.trim();
    override.province = addr.province.trim();
    override.district = addr.district.trim();
    override.ward = addr.ward.trim();
    override.fullAddress = buildFullAddress(addr);
    setIsSubmitting(true);
    try {
      const res = await submitCreateOrder(override);
      if (res) {
        setCreatedOrder(res);
        if (onOrderCreated) onOrderCreated(res);
        setTimeout(() => {
          setCreatedOrder(null);
          onClose();
        }, 1500);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-0 md:p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-[18px] max-md:rounded-none shadow-none-2xl border border-[#D2D2D7] max-md:border-0 overflow-hidden w-full max-w-5xl flex flex-col max-h-[92vh] max-md:h-[100dvh] max-md:max-h-[100dvh]">
        {/* Top Header (chi hien tren desktop; mobile dung header Pancake rieng) */}
        <div className="px-4 py-2.5 border-b border-[#D2D2D7] flex items-center justify-between bg-gray-50/70 max-md:hidden">
          <div className="flex items-center space-x-2.5">
            <span className="w-8 h-8 rounded-lg bg-[#0071E3] text-white flex items-center justify-center font-medium text-[13px]">
              <ShoppingBag className="w-4 h-4" />
            </span>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-[15px] font-semibold text-[#1D1D1F]">
                  Tạo đơn hàng
                </h2>
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            title="Đóng"
            className="w-11 h-11 md:w-9 md:h-9 flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Success Alert */}
        {createdOrder && (
          <div className="bg-emerald-600 text-white px-4 py-2 text-[13px] font-medium flex items-center space-x-2 animate-in slide-in-from-top">
            <CheckCircle2 className="w-4 h-4 text-emerald-200" />
            <span>
              {(createdOrder as any).reusedExistingOrder
                ? `Đã cập nhật đơn có sẵn ${createdOrder.code}!`
                : `Tạo thành công đơn ${createdOrder.code}!`}
            </span>
          </div>
        )}

        {/* MOBILE kieu Pancake: header + the San pham / Thanh toan / Ghi chu /
            Thong tin van chuyen + nut Luu full-width. Chi hien duoi md. */}
        <div className="flex min-h-0 flex-1 flex-col bg-[#F5F5F7] md:hidden">
          {/* Header mobile: back + "Tao don" + menu */}
          <div className="flex shrink-0 items-center gap-1 bg-white px-3 pb-2 pt-3">
            <button
              type="button"
              aria-label="Quay lại"
              onClick={onClose}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F5F5F7] text-[#1D1D1F]"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <span className="text-[17px] font-semibold text-[#1D1D1F]">Tạo đơn</span>
            <div className="ml-auto">
              <HoverDropdownMenu
                trigger={
                  <button
                    type="button"
                    aria-label="Menu"
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F5F5F7] text-[#1D1D1F]"
                  >
                    <Menu className="h-5 w-5" />
                  </button>
                }
                align="end"
                contentClassName="w-52"
              >
                <DropdownMenuItem onSelect={onClose} className="cursor-pointer">
                  <X />
                  <span>Hủy tạo đơn</span>
                </DropdownMenuItem>
              </HoverDropdownMenu>
            </div>
          </div>
          {/* Noi dung cuon */}
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2">
            {/* The San pham */}
            <div className="rounded-[18px] bg-white p-3">
              <div className="flex items-center">
                <span className="text-[14px] font-semibold text-[#1D1D1F]">Sản phẩm</span>
                <button
                  type="button"
                  onClick={() => setMobileProductPickerOpen((v) => !v)}
                  className="ml-auto flex items-center gap-0.5 text-[13px] text-[#6E6E73]"
                >
                  Chỉnh sửa
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 text-[13px]">
                <span className="flex min-w-0 items-center gap-2 text-[#1D1D1F]">
                  {(() => {
                    const ch =
                      (channels || []).find((c: any) => c.isConnected) || (channels || [])[0];
                    return ch?.avatar ? (
                      <img src={ch.avatar} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                    ) : (
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F5F5F7]">
                        <Store className="h-4 w-4 text-[#6E6E73]" />
                      </span>
                    );
                  })()}
                  <span className="truncate">
                    {((channels || []).find((c: any) => c.isConnected) || (channels || [])[0])
                      ?.name || "—"}
                  </span>
                </span>
                <span className="shrink-0 text-[#6E6E73]">
                  Số mẫu mã:{" "}
                  <span className="font-medium text-[#1D1D1F]">{draftOrder.items.length}</span>
                </span>
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-2 text-[13px]">
                <span className="flex min-w-0 items-center gap-2 text-[#1D1D1F]">
                  <Warehouse className="h-4 w-4 shrink-0 text-[#6E6E73]" />
                  <span className="truncate">
                    {warehouses.find((w) => w.id === draftOrder.warehouseId)?.name || "—"}
                  </span>
                </span>
                <span className="shrink-0 text-[#6E6E73]">
                  Số lượng SP:{" "}
                  <span className="font-medium text-[#1D1D1F]">
                    {draftOrder.items.reduce((s, it) => s + (it.quantity || 0), 0)}
                  </span>
                </span>
              </div>
              {/* Cac dong hang da chon */}
              {draftOrder.items.map((item, idx) => (
                <div key={item.id} className="mt-3 flex items-center gap-2 border-t border-[#D2D2D7] pt-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium text-[#1D1D1F]">
                      {item.productName}
                    </div>
                    <div className="text-[13px] tabular-nums text-[#6E6E73]">
                      {(item.unitPrice || 0).toLocaleString("vi-VN")} đ
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center rounded-lg border border-[#D2D2D7]">
                    <button
                      type="button"
                      aria-label="Giảm số lượng"
                      onClick={() => updateOrderItemQty(idx, item.quantity - 1)}
                      className="p-2 text-[#1D1D1F]"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-7 text-center text-[13px] font-medium tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      aria-label="Tăng số lượng"
                      onClick={() => updateOrderItemQty(idx, item.quantity + 1)}
                      className="p-2 text-[#1D1D1F]"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                  <span className="w-[74px] shrink-0 text-right text-[13px] font-medium tabular-nums text-[#1D1D1F]">
                    {(item.totalPrice || 0).toLocaleString("vi-VN")} đ
                  </span>
                  <button
                    type="button"
                    aria-label="Xóa sản phẩm"
                    onClick={() => removeOrderItem(idx)}
                    className="shrink-0 p-1.5 text-[#6E6E73]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {/* Tim + them san pham */}
              {mobileProductPickerOpen && (
                <div className="mt-3 space-y-2">
                  <input
                    value={searchProduct}
                    onChange={(e) => setSearchProduct(e.target.value)}
                    placeholder="Tìm sản phẩm..."
                    className="h-11 w-full rounded-lg border border-[#D2D2D7] px-3 text-[14px] outline-hidden"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {products
                      .filter((p) => p.status !== "INACTIVE")
                      .flatMap((p) =>
                        p.variants && p.variants.length > 0
                          ? p.variants.map((v) => ({ product: p, variant: v as ProductVariant }))
                          : [{ product: p, variant: undefined as ProductVariant | undefined }]
                      )
                      .filter(({ product: p, variant: v }) => {
                        if (!searchProduct.trim()) return true;
                        const q = searchProduct.trim().toLowerCase();
                        return (
                          p.name.toLowerCase().includes(q) ||
                          (v?.name || "").toLowerCase().includes(q) ||
                          (v?.sku || "").toLowerCase().includes(q) ||
                          (p.sku || "").toLowerCase().includes(q)
                        );
                      })
                      .slice(0, 24)
                      .map(({ product: p, variant: v }) => (
                        <button
                          key={v ? `${p.id}_${v.id}` : p.id}
                          type="button"
                          onClick={() => addOrderItem(p, 1, v)}
                          className="flex h-10 items-center gap-1 whitespace-nowrap rounded-lg border border-[#D2D2D7] bg-[#F5F5F7] px-3 text-[13px] font-medium text-[#1D1D1F]"
                        >
                          <Plus className="h-4 w-4 text-[#424245]" />
                          <span>
                            {v ? `${p.name} ${v.name}` : p.name} ({((v?.price ?? p.basePrice) || 0) / 1000}k)
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              )}
              <button
                type="button"
                onClick={() => setMobileProductPickerOpen((v) => !v)}
                className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#D2D2D7] text-[13px] font-medium text-[#1D1D1F]"
              >
                <Plus className="h-5 w-5" />
                Thêm sản phẩm
              </button>
            </div>
            {/* The Thanh toan */}
            <div className="rounded-[18px] bg-white p-3">
              <div className="flex items-center">
                <span className="text-[14px] font-semibold text-[#1D1D1F]">Thanh toán</span>
                <button
                  type="button"
                  onClick={() => setMobilePayEditOpen((v) => !v)}
                  className="ml-auto flex items-center gap-0.5 text-[13px] text-[#6E6E73]"
                >
                  Chỉnh sửa
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 space-y-2.5 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-[#1D1D1F]">Tổng số tiền</span>
                  <span className="font-medium tabular-nums text-[#1D1D1F]">
                    {subtotal.toLocaleString("vi-VN")} đ
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobilePayEditOpen((v) => !v)}
                  className="flex w-full items-center justify-between"
                >
                  <span className="flex items-center gap-1 text-[#1D1D1F]">
                    Giảm giá
                    <ChevronRight className="h-4 w-4 rotate-90 text-[#6E6E73]" />
                  </span>
                  <span className="font-medium tabular-nums text-[#16A34A]">
                    {draftOrder.discount.toLocaleString("vi-VN")} đ
                  </span>
                </button>
                <div className="flex justify-between">
                  <span className="text-[#1D1D1F]">Phí vận chuyển</span>
                  <span className="font-medium tabular-nums text-[#1D1D1F]">
                    {(draftOrder.isFreeShipping ? 0 : draftOrder.shippingFee).toLocaleString("vi-VN")} đ
                  </span>
                </div>
              </div>
              {mobilePayEditOpen && (
                <div className="mt-3 space-y-2 border-t border-[#D2D2D7] pt-3">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-[#6E6E73]">
                      Giảm giá (₫)
                      <input
                        type="number"
                        min="0"
                        value={draftOrder.discount || ""}
                        onChange={(e) => setDraftField("discount", Number(e.target.value) || 0)}
                        className="mt-1 h-11 w-full rounded-lg border border-[#D2D2D7] px-2 text-[14px] text-[#1D1D1F]"
                      />
                    </label>
                    <label className="text-xs text-[#6E6E73]">
                      Phí ship (₫)
                      <input
                        type="number"
                        min="0"
                        value={draftOrder.shippingFee || ""}
                        onChange={(e) => setDraftField("shippingFee", Number(e.target.value) || 0)}
                        className="mt-1 h-11 w-full rounded-lg border border-[#D2D2D7] px-2 text-[14px] text-[#1D1D1F]"
                      />
                    </label>
                  </div>
                  <label className="flex items-center gap-2 text-[13px] text-[#1D1D1F]">
                    <input
                      type="checkbox"
                      checked={draftOrder.isFreeShipping}
                      onChange={(e) => setDraftField("isFreeShipping", e.target.checked)}
                      className="h-4 w-4"
                    />
                    Miễn phí giao hàng
                  </label>
                  <label className="flex items-center gap-2 text-[13px] text-[#1D1D1F]">
                    <input
                      type="checkbox"
                      checked={draftOrder.isPaid}
                      onChange={(e) => {
                        setDraftField("isPaid", e.target.checked);
                        setDraftField("paymentMethod", e.target.checked ? "BANK_TRANSFER" : "COD");
                      }}
                      className="h-4 w-4"
                    />
                    Khách đã chuyển khoản trước
                  </label>
                </div>
              )}
            </div>
            {/* The Ghi chu */}
            <div className="rounded-[18px] bg-white p-3">
              <div className="text-[14px] font-semibold text-[#1D1D1F]">Ghi chú</div>
              {draftOrder.printNote ? (
                <textarea
                  value={draftOrder.printNote}
                  onChange={(e) => setDraftField("printNote", e.target.value)}
                  rows={2}
                  className="mt-3 w-full rounded-lg border border-[#D2D2D7] px-3 py-2 text-[13px]"
                />
              ) : mobileNoteOpen ? (
                <textarea
                  value={draftOrder.printNote}
                  onChange={(e) => setDraftField("printNote", e.target.value)}
                  placeholder="Ghi chú in trên phiếu gửi..."
                  rows={2}
                  autoFocus
                  className="mt-3 w-full rounded-lg border border-[#D2D2D7] px-3 py-2 text-[13px]"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setMobileNoteOpen(true)}
                  className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#D2D2D7] text-[13px] font-medium text-[#1D1D1F]"
                >
                  <Plus className="h-5 w-5" />
                  Thêm ghi chú
                </button>
              )}
            </div>
            {/* The Thong tin van chuyen */}
            <div className="rounded-[18px] bg-white p-3">
              <div className="flex items-center">
                <span className="text-[14px] font-semibold text-[#1D1D1F]">Thông tin vận chuyển</span>
                <button
                  type="button"
                  onClick={() => setMobileShipEditOpen((v) => !v)}
                  className="ml-auto flex items-center gap-0.5 text-[13px] text-[#6E6E73]"
                >
                  Chỉnh sửa
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#6E6E73]">
                    Tên khách hàng
                  </label>
                  <input
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[#D2D2D7] px-3 text-[14px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#6E6E73]">
                    Số điện thoại
                  </label>
                  <input
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[#D2D2D7] px-3 text-[14px]"
                  />
                </div>
              </div>
              <div className="mt-2">
                {renderAddressSource()}
                <AddressPicker
                  key={`${hasAddressPickerValue(savedOrderAddress) ? "edit" : "create"}-${activeConversation?.id || "no-conv"}-${customer?.id || "no-customer"}-${openNewOrder?.id || "new"}`}
                  value={addr}
                  onChange={handleAddrChange}
                  onAddressFocus={() => setShowAddressCandidates(true)}
                  onAdminPickerOpen={() => setShowAddressCandidates(false)}
                />
                {renderAddressCandidates()}
              </div>
              {mobileShipEditOpen && (
                <div className="mt-3 space-y-1.5 border-t border-[#D2D2D7] pt-3">
                  <div className="text-[13px] font-medium text-[#6E6E73]">
                    Đơn vị vận chuyển — bấm 1 lần nữa để bỏ chọn (lưu hãng trống)
                  </div>
                  {carrierList.map((c) => {
                    const isSelected = draftOrder.carrierProvider === c.id;
                    return (
                      <div
                        key={c.id}
                        onClick={() => setDraftField("carrierProvider", isSelected ? "" : c.id)}
                        className={`flex cursor-pointer items-center justify-between rounded-xl border p-2.5 ${
                          isSelected
                            ? "border-blue-600 bg-[#F5F5F7]"
                            : "border-[#D2D2D7] bg-white"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="radio"
                            name="mobile_carrier"
                            checked={isSelected}
                            onChange={() => setDraftField("carrierProvider", c.id)}
                            className="text-[#424245]"
                          />
                          <div>
                            <strong className="block text-[13px] font-medium text-[#1D1D1F]">
                              {c.label}
                            </strong>
                            <span className="text-xs text-gray-400">{c.eta}</span>
                          </div>
                        </div>
                        <span className="text-[13px] font-medium text-[#1D1D1F]">{c.fee}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          {/* Footer: nut Luu full-width */}
          <div className="flex shrink-0 items-center gap-3 border-t border-[#D2D2D7] bg-white px-3 pt-2.5" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
            <div className="shrink-0 leading-tight">
              <div className="text-[11px] text-[#6E6E73]">{paymentSummary.label}</div>
              <div className="text-[15px] font-semibold tabular-nums text-[#1D1D1F]">{paymentSummary.amount.toLocaleString("vi-VN")}₫</div>
            </div>
            <button
              type="button"
              onClick={handleCreate}
              disabled={isSubmitting}
              className="h-11 min-w-0 flex-1 rounded-full bg-[#0071E3] text-[14px] font-semibold text-white disabled:opacity-60"
            >
              {isSubmitting ? "Đang lưu..." : "Lưu"}
            </button>
          </div>
        </div>

        {/* Body 2 Columns: Left Customer & Warehouse | Right Products & Payment (desktop) */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 max-md:hidden">
          {/* Left Column (5 cols): Customer & Warehouse & Carrier */}
          <div className="lg:col-span-5 space-y-3">
            {/* Warehouse & Channel */}
            <div className="bg-white p-3 rounded-[18px] border border-[#D2D2D7] space-y-2 text-[13px]">
              <span className="font-medium text-gray-800 flex items-center space-x-1.5">
                <Building2 className="w-4 h-4 text-[#424245]" />
                <span>Kho xuất hàng & Kênh bán</span>
              </span>

              <div className="space-y-2">
                <div>
                  <label className="text-xs font-medium text-[#6E6E73] block mb-0.5">Kho hàng</label>
                  <select
                    value={draftOrder.warehouseId}
                    onChange={(e) => setDraftField("warehouseId", e.target.value)}
                    className="w-full h-10 px-3 bg-white border border-[#D2D2D7] rounded-lg text-[13px] font-medium outline-hidden"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} — {w.code}{w.isDefault ? " (Mặc định)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-[#6E6E73] block mb-0.5">Nhân viên chốt đơn (Sale)</label>
                  <select
                    value={draftOrder.assignedSale}
                    onChange={(e) => setDraftField("assignedSale", e.target.value)}
                    className="w-full h-10 px-3 bg-white border border-[#D2D2D7] rounded-lg text-[13px] font-medium outline-hidden"
                  >
                    <option value="Nguyễn Hoàng">Nguyễn Hoàng (Sale 1)</option>
                    <option value="Lê Mai">Lê Mai (Sale 2)</option>
                    <option value="Trần Thảo">Trần Thảo (Sale 3)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Customer Details */}
            <div className="bg-white p-3 rounded-[18px] border border-[#D2D2D7] space-y-2.5 text-[13px]">
              <div className="flex items-center justify-between">
                <span className="font-medium text-gray-800 flex items-center space-x-1.5">
                  <User className="w-4 h-4 text-[#424245]" />
                  <span>Thông tin người nhận</span>
                </span>
                <span className="text-xs font-medium text-[#515154]">
                  Viettel (098...)
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-medium text-[#6E6E73] block mb-0.5">Số điện thoại</label>
                  <input
                    type="text"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full h-10 px-3 bg-amber-50 border border-amber-300 rounded-lg text-[13px] font-medium text-[#1D1D1F] outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#6E6E73] block mb-0.5">Tên khách hàng</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full h-10 px-3 bg-white border border-[#D2D2D7] rounded-lg text-[13px] font-medium outline-hidden"
                  />
                </div>
              </div>

              {/* Dia chi giao hang (picker: dan dia chi / chon dia gioi cu-moi) */}
              {renderAddressSource()}
              <AddressPicker
                key={`${hasAddressPickerValue(savedOrderAddress) ? "edit" : "create"}-${activeConversation?.id || "no-conv"}-${customer?.id || "no-customer"}-${openNewOrder?.id || "new"}`}
                value={addr}
                onChange={handleAddrChange}
                onAddressFocus={() => setShowAddressCandidates(true)}
                onAdminPickerOpen={() => setShowAddressCandidates(false)}
              />
              {renderAddressCandidates()}

              <div>
                <label className="text-xs font-medium text-[#6E6E73] block mb-0.5">Ghi chú in trên phiếu gửi</label>
                <input
                  type="text"
                  value={draftOrder.printNote}
                  onChange={(e) => setDraftField("printNote", e.target.value)}
                  className="w-full h-10 px-3 bg-white border border-[#D2D2D7] rounded-lg text-[13px] outline-hidden"
                />
              </div>
            </div>

            {/* Carrier Selector */}
            <div className="bg-white p-3 rounded-[18px] border border-[#D2D2D7] space-y-2 text-[13px]">
              <span className="font-medium text-gray-800 flex items-center space-x-1.5">
                <Truck className="w-4 h-4 text-[#424245]" />
                <span>Chọn Đơn vị vận chuyển</span>
              </span>

              <div className="space-y-1.5">
                {carrierList.map((c) => {
                  const isSelected = draftOrder.carrierProvider === c.id;
                  return (
                    <div
                      key={c.id}
                      onClick={() => setDraftField("carrierProvider", c.id)}
                      className={`p-2.5 rounded-[18px] border cursor-pointer flex items-center justify-between transition-all ${
                        isSelected
                          ? "bg-[#F5F5F7] border-blue-600 ring-2 ring-blue-500/20"
                          : "bg-white border-[#D2D2D7] hover:bg-gray-100/70"
                      }`}
                    >
                      <div className="flex items-center space-x-2">
                        <input
                          type="radio"
                          name="dedicated_carrier"
                          checked={isSelected}
                          onChange={() => setDraftField("carrierProvider", c.id)}
                          className="text-[#424245]"
                        />
                        <div>
                          <strong className="text-[13px] font-medium text-[#1D1D1F] block">{c.label}</strong>
                          <span className="text-xs text-gray-400">{c.eta}</span>
                        </div>
                      </div>
                      <span className="font-medium text-[#1D1D1F] text-[13px]">{c.fee}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column (7 cols): Products & Payment Calculation */}
          <div className="lg:col-span-7 flex flex-col space-y-3">
            {/* Products Selection Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[13px] text-gray-900 flex items-center space-x-1.5">
                  <ShoppingBag className="w-4 h-4 text-[#424245]" />
                  <span>Danh sách sản phẩm ({draftOrder.items.length})</span>
                </span>

                <button
                  onClick={() => {
                    const activeList = products.filter((p) => p.status !== "INACTIVE");
                    const combo = activeList.find((p) => p.name.toLowerCase().includes("combo")) || activeList[0];
                    if (combo) addOrderItem(combo, 1);
                  }}
                  className="h-11 md:h-9 px-3.5 rounded-lg bg-white text-[#424245] border border-[#D2D2D7] font-medium text-[13px] hover:bg-white flex items-center space-x-1 transition-all"
                >
                  <Sparkles className="w-4 h-4 text-[#6E6E73]" />
                  <span>+ Combo Tiết Kiệm</span>
                </button>
              </div>

              {/* Quick Product Chips */}
              <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 scrollbar-none">
                {products
                  .filter((p) => p.status !== "INACTIVE")
                  .flatMap((p) =>
                    p.variants && p.variants.length > 0
                      ? p.variants.map((v) => ({ product: p, variant: v as ProductVariant }))
                      : [{ product: p, variant: undefined as ProductVariant | undefined }]
                  )
                  .map(({ product: p, variant: v }) => (
                    <button
                      key={v ? `${p.id}_${v.id}` : p.id}
                      onClick={() => addOrderItem(p, 1, v)}
                      className="h-11 md:h-9 px-3.5 rounded-lg bg-[#F5F5F7] text-[#1D1D1F] border border-[#D2D2D7] text-[13px] font-medium hover:bg-[#F5F5F7] whitespace-nowrap flex items-center space-x-1 shrink-0"
                    >
                      <Plus className="w-4 h-4 text-[#424245]" />
                      <span>{v ? `${p.name} ${v.name}` : p.name} ({((v?.price ?? p.basePrice) || 0) / 1000}k)</span>
                    </button>
                  ))}
              </div>

              {/* Items Table */}
              <div className="border border-[#D2D2D7] rounded-[18px] overflow-hidden divide-y divide-slate-100 max-h-[260px] overflow-y-auto">
                {draftOrder.items.length === 0 ? (
                  <div className="p-8 text-center text-xs text-gray-400">
                    Chưa có sản phẩm nào. Nhấp vào các nút phía trên để thêm.
                  </div>
                ) : (
                  draftOrder.items.map((item, idx) => (
                    <div
                      key={item.id}
                      className="p-3 flex items-center justify-between bg-white text-[13px] hover:bg-white"
                    >
                      <div className="flex-1 pr-3">
                        <h4 className="font-medium text-[13px] text-[#1D1D1F]">{item.productName}</h4>
                        <div className="flex items-center space-x-2 mt-0.5">
                          <span className="text-xs text-gray-400">SKU: {item.sku}</span>
                          <span className="text-xs text-gray-300">•</span>
                          <div className="flex items-center space-x-1">
                            <span className="text-xs text-gray-500 font-medium">Giá:</span>
                            <input
                              type="number"
                              min="0"
                              step="1000"
                              value={item.unitPrice}
                              onChange={(e) => updateOrderItemPrice(idx, Number(e.target.value) || 0)}
                              className="h-8 w-20 px-1.5 border border-gray-300 rounded text-[13px] font-medium text-gray-900 bg-white text-right tabular-nums focus:outline-hidden focus:border-blue-500"
                              title="Chỉnh sửa đơn giá"
                            />
                            <span className="text-xs text-gray-500 font-medium">₫</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center space-x-3 shrink-0">
                        <div className="flex items-center border border-[#D2D2D7] rounded-lg">
                          <button
                            onClick={() => updateOrderItemQty(idx, item.quantity - 1)}
                            className="p-2.5 md:p-1 hover:bg-gray-100 text-gray-600"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) => updateOrderItemQty(idx, Math.max(1, Number(e.target.value) || 1))}
                            className="w-10 text-center font-medium text-[13px] outline-hidden tabular-nums"
                          />
                          <button
                            onClick={() => updateOrderItemQty(idx, item.quantity + 1)}
                            className="p-2.5 md:p-1 hover:bg-gray-100 text-gray-600"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>

                        <span className="font-medium text-[#1D1D1F] w-24 text-right tabular-nums">
                          {item.totalPrice.toLocaleString("vi-VN")}₫
                        </span>

                        <button
                          onClick={() => removeOrderItem(idx)}
                          className="p-2.5 md:p-1 text-gray-400 hover:text-red-500 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Payment Summary Box */}
            <div className="bg-white rounded-[18px] p-3 border border-[#D2D2D7] space-y-3 text-[13px]">
              <div className="flex items-center space-x-4">
                <label className="flex items-center space-x-1.5 cursor-pointer font-medium text-gray-700">
                  <input
                    type="checkbox"
                    checked={draftOrder.isFreeShipping}
                    onChange={(e) => setDraftField("isFreeShipping", e.target.checked)}
                    className="w-4 h-4 text-[#424245] rounded"
                  />
                  <span>Miễn phí giao hàng (Freeship)</span>
                </label>

                <label className="flex items-center space-x-1.5 cursor-pointer font-medium text-gray-700">
                  <input
                    type="checkbox"
                    checked={draftOrder.isPaid}
                    onChange={(e) => {
                      setDraftField("isPaid", e.target.checked);
                      setDraftField("paymentMethod", e.target.checked ? "BANK_TRANSFER" : "COD");
                    }}
                    className="w-4 h-4 text-[#424245] rounded"
                  />
                  <span>Khách đã chuyển khoản trước</span>
                </label>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-[#D2D2D7]">
                <div className="flex justify-between text-gray-600">
                  <span>Tiền hàng:</span>
                  <span className="font-medium tabular-nums">{subtotal.toLocaleString("vi-VN")}₫</span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>Phí ship báo khách:</span>
                  <span className="font-medium">
                    {draftOrder.isFreeShipping ? (
                      <span className="text-emerald-600">0₫ (Freeship)</span>
                    ) : (
                      `${draftOrder.shippingFee.toLocaleString("vi-VN")}₫`
                    )}
                  </span>
                </div>
                <div className="flex justify-between items-center text-gray-600">
                  <span>Giảm giá:</span>
                  <div className="flex items-center space-x-1">
                    <span>-</span>
                    <input
                      type="number"
                      value={draftOrder.discount || 0}
                      onChange={(e) => setDraftField("discount", Number(e.target.value))}
                      className="h-8 w-20 px-2 bg-white border border-[#D2D2D7] rounded text-right font-normal text-[13px] tabular-nums"
                    />
                    <span>₫</span>
                  </div>
                </div>

              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions (desktop) */}
        <div className="shrink-0 px-4 py-2.5 bg-white border-t border-[#D2D2D7] flex items-center justify-between gap-3 max-md:hidden">
          <div className="leading-tight">
            <div className="text-[11px] text-[#6E6E73]">{paymentSummary.label}</div>
            <div className="text-[15px] font-semibold tabular-nums text-[#1D1D1F]">{paymentSummary.amount.toLocaleString("vi-VN")}₫</div>
          </div>

          <div className="flex items-center space-x-2.5">
            <button
              onClick={onClose}
              className="h-9 px-4 text-[13px] font-medium text-[#424245] hover:bg-[#F5F5F7] rounded-full bg-white border border-[#D2D2D7]"
            >
              Đóng
            </button>
            <button
              onClick={handleCreate}
              disabled={isSubmitting}
              className="h-9 px-5 text-[13px] font-semibold text-white bg-[#0071E3] hover:bg-[#0077ED] rounded-full shadow-none flex items-center space-x-2 cursor-pointer disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSubmitting ? "Đang lưu..." : "Tạo đơn"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
