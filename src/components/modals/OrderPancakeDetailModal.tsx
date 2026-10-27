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
  Scissors,
  Search,
  Filter,
  MoreVertical,
  Calendar,
  AlertTriangle,
  Upload,
  Printer,
  Save,
  Check,
  ChevronDown,
  Trash2,
  Plus,
  Minus,
  Sparkles,
  ShoppingBag,
  User,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { Order, OrderItem, OrderStatus, CarrierProvider, Product } from "@/types";
import { detectCarrier } from "@/lib/vietnameseAddressParser";
import { CustomerAvatar } from "../conversations/CustomerAvatar";

interface OrderPancakeDetailModalProps {
  isOpen: boolean;
  order: Order | null;
  onClose: () => void;
  onSave?: (updatedOrder: Order) => void;
}

export function OrderPancakeDetailModal({
  isOpen,
  order,
  onClose,
  onSave,
}: OrderPancakeDetailModalProps) {
  const { products, updateOrderInfo, updateCustomer } = useCrmStore();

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

  // Carrier State
  const [carrierProvider, setCarrierProvider] = useState<CarrierProvider>("GHN");
  const [carrierTrackingCode, setCarrierTrackingCode] = useState("");
  const [carrierFee, setCarrierFee] = useState(0);
  const [carrierDimensions, setCarrierDimensions] = useState({ length: 0, width: 0, height: 0 });

  // Items State
  const [items, setItems] = useState<OrderItem[]>([]);
  const [productSearch, setProductSearch] = useState("");
  const [itemSearchInOrder, setItemSearchInOrder] = useState("");
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [productTab, setProductTab] = useState<"PRODUCT" | "COMBO">("PRODUCT");

  // Financials State
  const [isFreeShipping, setIsFreeShipping] = useState(false);
  const [onlyChargeReturnFee, setOnlyChargeReturnFee] = useState(false);
  const [weightGrams, setWeightGrams] = useState(400);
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
  const [isStatusDropdownOpen, setIsStatusDropdownOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Sync state when order changes
  useEffect(() => {
    if (!order) return;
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

    setReceiverName(order.receiverName || order.customerName || "");
    setReceiverPhone(order.receiverPhone || order.customerPhone || "");
    setDetailAddress(order.detailAddress || order.customerAddress || order.fullAddress || "");
    setProvinceDistrictWard(
      [order.province, order.district, order.ward].filter(Boolean).join(", ")
    );
    setExpectedDeliveryDate(order.expectedDeliveryDate || "");

    setCarrierProvider(order.carrierProvider || "GHN");
    setCarrierTrackingCode(order.carrierTrackingCode || "");
    setCarrierFee(order.carrierFee || 0);

    setItems(order.items && order.items.length > 0 ? [...order.items] : []);
    setIsFreeShipping(!!order.isFreeShipping);
    setWeightGrams(order.weightGrams || 400);
    setDiscount(order.discount || 0);
    setShippingFee(order.shippingFee || 0);
    setSurcharge(order.surcharge || 0);
    setTransferAmount(order.transferAmount || (order.isPaid ? order.totalAmount : 0));

    setInternalNote(order.internalNote || "");
    setPrintNote(order.printNote || "");
    setStatus(order.status || "NEW");
    setIsPrinted(!!order.isPrinted);
  }, [order]);

  // Keyboard Shortcuts (F2: Save, F4: Print, Esc: Close)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        handleSave();
      } else if (e.key === "F4") {
        e.preventDefault();
        window.print();
      } else if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, items, discount, shippingFee, surcharge, transferAmount, customerName, customerPhone]);

  // Product Matching for F9 Search
  const matchingProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return [];
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.variants?.some((v) => v.name.toLowerCase().includes(q) || v.sku.toLowerCase().includes(q))
    );
  }, [products, productSearch]);

  // Financial Calculations
  const subtotal = items.reduce((acc, it) => acc + (it.unitPrice || 0) * (it.quantity || 1), 0);
  const effectiveShipping = isFreeShipping ? 0 : shippingFee;
  const totalAmount = Math.max(0, subtotal + effectiveShipping + surcharge - discount);
  const codAmount = Math.max(0, totalAmount - transferAmount);
  const remainingAmount = codAmount;

  const handleAddProduct = (prod: Product, variant?: any) => {
    const targetName = variant ? `${prod.name} (${variant.name})` : prod.name;
    const targetSku = variant ? variant.sku : prod.sku;
    const targetPrice = variant ? Number(variant.price) || 0 : prod.basePrice || 0;

    const existingIdx = items.findIndex((it) => it.sku === targetSku);
    if (existingIdx >= 0) {
      const updated = [...items];
      updated[existingIdx].quantity += 1;
      updated[existingIdx].totalPrice = updated[existingIdx].quantity * updated[existingIdx].unitPrice;
      setItems(updated);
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
    const updated = [...items];
    const safePrice = Math.max(0, newPrice);
    updated[idx].unitPrice = safePrice;
    updated[idx].totalPrice = safePrice * updated[idx].quantity;
    setItems(updated);
  };

  const handleUpdateItemQty = (idx: number, newQty: number) => {
    if (newQty <= 0) {
      setItems(items.filter((_, i) => i !== idx));
      return;
    }
    const updated = [...items];
    updated[idx].quantity = newQty;
    updated[idx].totalPrice = newQty * updated[idx].unitPrice;
    setItems(updated);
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
        receiverName: receiverName.trim(),
        receiverPhone: receiverPhone.trim(),
        customerAddress: fullAddr,
        fullAddress: fullAddr,
        detailAddress: trimmedDetail,
        assignedSale,
        packingStaff,
        careStaff,
        marketer,
        items,
        isFreeShipping,
        weightGrams,
        discount,
        shippingFee: effectiveShipping,
        surcharge,
        transferAmount,
        totalAmount,
        codAmount,
        isPaid: transferAmount >= totalAmount,
        carrierProvider,
        carrierTrackingCode: carrierTrackingCode.trim(),
        carrierFee,
        internalNote,
        printNote,
        status,
        isPrinted,
        expectedDeliveryDate,
      };

      await updateOrderInfo(order.id, updates);

      if (order.customerId) {
        updateCustomer(order.customerId, {
          name: customerName.trim(),
          phone: customerPhone.trim(),
          fullAddress: fullAddr,
          detailAddress: detailAddress.trim(),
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

  const handleCopyCode = () => {
    navigator.clipboard.writeText(formCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const carrierSimBadge = customerPhone ? detectCarrier(customerPhone) : "";

  if (!isOpen || !order) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-hidden animate-in fade-in duration-150 select-none">
      <div className="bg-[#f0f2f5] rounded-2xl shadow-2xl border border-zinc-300 w-full max-w-[1400px] h-[95vh] flex flex-col overflow-hidden text-xs text-zinc-900 font-sans">
        {/* 1. TOP HEADER BAR */}
        <div className="bg-white border-b border-zinc-200 px-4 py-2.5 flex items-center justify-between shrink-0">
          {/* Left: Code, Assignee, System Badge */}
          <div className="flex items-center space-x-3">
            {/* Order Code */}
            <div className="flex items-center space-x-1 font-bold text-sm text-zinc-900">
              <span className="text-blue-600 font-extrabold">{formCode}</span>
              <button
                onClick={handleCopyCode}
                title="Sao chép mã đơn"
                className="p-1 hover:bg-zinc-100 rounded text-zinc-500 hover:text-zinc-800 transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                title="Xem chi tiết trên kênh"
                className="p-1 hover:bg-zinc-100 rounded text-zinc-500 hover:text-zinc-800 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
              <button
                title="Lịch sử đơn hàng"
                className="p-1 hover:bg-zinc-100 rounded text-zinc-500 hover:text-zinc-800 transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
              {copiedCode && (
                <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 px-1.5 py-0.2 rounded">
                  ✓ Đã chép
                </span>
              )}
            </div>

            <div className="h-4 w-px bg-zinc-200" />

            {/* Phân công cho */}
            <div className="flex items-center space-x-1.5 text-xs text-zinc-600">
              <span>Phân công cho</span>
              <Edit2 className="w-3 h-3 text-zinc-400 cursor-pointer" />
              <div className="flex items-center space-x-1 px-2 py-0.5 bg-zinc-100 hover:bg-zinc-200 rounded-full font-semibold text-zinc-800 cursor-pointer">
                <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] font-bold">
                  {assignedSale.charAt(0)}
                </span>
                <span>{assignedSale}</span>
              </div>
            </div>

            <div className="h-4 w-px bg-zinc-200" />

            {/* Badge Hệ thống */}
            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-teal-50 text-teal-700 border border-teal-200">
              <span className="w-2 h-2 rounded-full bg-teal-500" />
              <span>Hệ thống</span>
            </span>
          </div>

          {/* Right Toolbar & Close Button */}
          <div className="flex items-center space-x-1 text-zinc-500">
            <button title="Lịch sử" className="p-1.5 hover:bg-zinc-100 rounded-md">
              <History className="w-4 h-4" />
            </button>
            <button title="Khóa chỉnh sửa" className="p-1.5 hover:bg-zinc-100 rounded-md">
              <Lock className="w-4 h-4" />
            </button>
            <button title="Toàn màn hình" className="p-1.5 hover:bg-zinc-100 rounded-md">
              <Maximize2 className="w-4 h-4" />
            </button>
            <button
              onClick={onClose}
              title="Đóng (Esc)"
              className="p-1.5 hover:bg-zinc-100 hover:text-zinc-900 rounded-md transition-colors ml-1"
            >
              <X className="w-5 h-5 text-zinc-600" />
            </button>
          </div>
        </div>

        {/* 2. MAIN BODY (SCROLLABLE 2 COLUMNS) */}
        <div className="flex-1 overflow-y-auto p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3.5">
          {/* LEFT COLUMN: PRODUCTS, FINANCIALS, PAYMENT, NOTES (8 cols) */}
          <div className="lg:col-span-8 space-y-3.5">
            {/* BOX 1: SẢN PHẨM & TÌM KIẾM */}
            <div className="bg-white rounded-xl border border-zinc-200 p-3.5 space-y-3 shadow-2xs">
              {/* Tabs: Sản phẩm | Combo + Search F9 */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-zinc-100 pb-2.5">
                <div className="flex items-center space-x-2">
                  <button
                    onClick={() => setProductTab("PRODUCT")}
                    className={`px-3 py-1 rounded-md font-bold text-xs transition-colors ${
                      productTab === "PRODUCT"
                        ? "bg-blue-50 text-blue-700 border border-blue-200"
                        : "text-zinc-600 hover:bg-zinc-100"
                    }`}
                  >
                    Sản phẩm
                  </button>
                  <button
                    onClick={() => setProductTab("COMBO")}
                    className={`px-3 py-1 rounded-md font-bold text-xs transition-colors ${
                      productTab === "COMBO"
                        ? "bg-blue-50 text-blue-700 border border-blue-200"
                        : "text-zinc-600 hover:bg-zinc-100"
                    }`}
                  >
                    Combo
                  </button>
                </div>

                <div className="flex items-center space-x-2">
                  {/* Search input with F9 */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                      placeholder="Tìm sản phẩm (F9)"
                      className="pl-8 pr-3 py-1 bg-zinc-50 border border-zinc-200 rounded-lg text-xs w-48 sm:w-60 focus:bg-white focus:outline-hidden focus:border-blue-500 font-medium"
                    />

                    {/* F9 suggestions dropdown */}
                    {productSearch && (
                      <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-zinc-200 rounded-xl shadow-xl z-30 max-h-56 overflow-y-auto divide-y divide-zinc-100">
                        {matchingProducts.length === 0 ? (
                          <div className="p-3 text-center text-zinc-400">Không tìm thấy sản phẩm</div>
                        ) : (
                          matchingProducts.map((p) => (
                            <div
                              key={p.id}
                              onClick={() => handleAddProduct(p)}
                              className="p-2 hover:bg-blue-50 cursor-pointer flex items-center justify-between transition-colors"
                            >
                              <div className="min-w-0 pr-2">
                                <span className="font-bold text-zinc-900 block truncate">{p.name}</span>
                                <span className="text-[10px] text-zinc-500 font-mono">SKU: {p.sku}</span>
                              </div>
                              <span className="font-bold text-blue-700 shrink-0">
                                {p.basePrice.toLocaleString("vi-VN")} đ
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  <label className="flex items-center space-x-1.5 text-xs text-zinc-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlyInStock}
                      onChange={(e) => setOnlyInStock(e.target.checked)}
                      className="rounded text-blue-600"
                    />
                    <span>Còn hàng</span>
                  </label>
                </div>
              </div>

              {/* Subhead count & Filter in Order */}
              <div className="flex items-center justify-between text-[11px] text-zinc-500 bg-zinc-50/70 p-2 rounded-lg border border-zinc-100">
                <div className="flex items-center space-x-3">
                  <span>
                    Số mẫu mã: <strong className="text-zinc-800">{items.length}</strong>
                  </span>
                  <span>
                    Số lượng SP:{" "}
                    <strong className="text-zinc-800">
                      {items.reduce((sum, it) => sum + (it.quantity || 1), 0)}
                    </strong>
                  </span>
                  <button title="Chụp ảnh / Tải ảnh" className="p-1 hover:bg-zinc-200 rounded">
                    <Camera className="w-3.5 h-3.5 text-zinc-600" />
                  </button>
                  <button className="px-2 py-0.5 bg-white border border-zinc-200 hover:bg-zinc-100 rounded text-zinc-700 font-semibold flex items-center space-x-1">
                    <Scissors className="w-3 h-3" />
                    <span>Tách</span>
                  </button>
                </div>

                <div className="relative">
                  <input
                    type="text"
                    value={itemSearchInOrder}
                    onChange={(e) => setItemSearchInOrder(e.target.value)}
                    placeholder="Tìm sản phẩm trong đơn"
                    className="pl-2 pr-6 py-0.5 bg-white border border-zinc-200 rounded text-[11px] w-40 focus:outline-hidden"
                  />
                  <Filter className="w-3 h-3 text-zinc-400 absolute right-2 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              {/* Items List matching Pancake row style */}
              <div className="divide-y divide-zinc-100">
                {items.length === 0 ? (
                  <div className="p-8 text-center text-zinc-400">
                    Đơn hàng chưa có sản phẩm nào. Dùng ô tìm kiếm phía trên để thêm sản phẩm.
                  </div>
                ) : (
                  items
                    .filter(
                      (it) =>
                        !itemSearchInOrder ||
                        it.productName.toLowerCase().includes(itemSearchInOrder.toLowerCase()) ||
                        it.sku.toLowerCase().includes(itemSearchInOrder.toLowerCase())
                    )
                    .map((it, idx) => (
                      <div key={it.id || idx} className="py-2.5 flex items-start justify-between gap-3 group">
                        {/* Left: Thumbnail + Name + Variant tags + Notes link */}
                        <div className="flex items-start space-x-2.5 min-w-0 flex-1">
                          <div className="w-12 h-12 rounded-lg bg-zinc-100 border border-zinc-200 flex items-center justify-center shrink-0 text-zinc-400 overflow-hidden">
                            <ShoppingBag className="w-5 h-5 text-zinc-300" />
                          </div>

                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center space-x-1.5 flex-wrap gap-y-1">
                              <span className="px-1.5 py-0.2 bg-emerald-100 text-emerald-800 font-bold text-[10px] rounded uppercase">
                                {it.sku ? it.sku.split("-")[0] : "SP"}
                              </span>
                              <span className="px-1.5 py-0.2 bg-pink-100 text-pink-800 font-bold text-[10px] rounded uppercase">
                                {it.sku || "V1"}
                              </span>
                              <span className="font-bold text-zinc-900 text-xs truncate">
                                {it.productName}
                              </span>
                            </div>

                            <div className="text-[11px] text-zinc-500 flex items-center space-x-3">
                              <span className="bg-zinc-100 px-1 rounded text-zinc-700">200 g</span>
                              <button
                                onClick={() => {
                                  const note = prompt("Nhập ghi chú cho sản phẩm này:", it.itemNote || "");
                                  if (note !== null) {
                                    const upd = [...items];
                                    upd[idx].itemNote = note;
                                    setItems(upd);
                                  }
                                }}
                                className="text-blue-600 hover:underline flex items-center space-x-1"
                              >
                                <User className="w-3 h-3 text-zinc-400" />
                                <span>{it.itemNote ? `Ghi chú: ${it.itemNote}` : "Ghi chú"}</span>
                              </button>
                            </div>

                            <div className="flex items-center space-x-4 text-[10px] text-zinc-400">
                              <span>Thuế: 0 %</span>
                              <span>Khuyến mãi: 0 đ</span>
                            </div>
                          </div>
                        </div>

                        {/* Right: Editable Unit Price, Quantity, Line Total, Delete */}
                        <div className="flex items-center space-x-2 shrink-0 self-center">
                          {/* Unit price input */}
                          <div className="flex items-center space-x-1">
                            <input
                              type="number"
                              min="0"
                              step="1000"
                              value={it.unitPrice}
                              onChange={(e) => handleUpdateItemPrice(idx, Number(e.target.value) || 0)}
                              className="w-20 px-1.5 py-1 bg-white border border-zinc-200 rounded text-right font-bold text-xs text-zinc-900 tabular-nums focus:outline-hidden focus:border-blue-500"
                            />
                            <span className="text-zinc-500 font-medium">đ</span>
                          </div>

                          <span className="text-zinc-400">×</span>

                          {/* Quantity input with - / + */}
                          <div className="flex items-center border border-zinc-200 rounded bg-white">
                            <button
                              onClick={() => handleUpdateItemQty(idx, it.quantity - 1)}
                              className="p-1 hover:bg-zinc-100 text-zinc-500"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <input
                              type="number"
                              min="1"
                              value={it.quantity}
                              onChange={(e) =>
                                handleUpdateItemQty(idx, Math.max(1, Number(e.target.value) || 1))
                              }
                              className="w-8 text-center text-xs font-bold text-zinc-900 outline-hidden tabular-nums"
                            />
                            <button
                              onClick={() => handleUpdateItemQty(idx, it.quantity + 1)}
                              className="p-1 hover:bg-zinc-100 text-zinc-500"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>

                          {/* Line Total */}
                          <span className="w-24 text-right font-bold text-xs text-blue-700 tabular-nums">
                            {it.totalPrice.toLocaleString("vi-VN")} đ
                          </span>

                          {/* Swap icon */}
                          <button
                            title="Đổi mẫu mã"
                            className="p-1 text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 rounded"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                          </button>

                          {/* Delete X button in red border */}
                          <button
                            onClick={() => handleRemoveItem(idx)}
                            title="Xóa sản phẩm"
                            className="p-1 text-rose-500 hover:bg-rose-50 rounded border border-rose-200 transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                )}
              </div>
            </div>

            {/* 3 BOTTOM FINANCIALS BLOCKS: GIÁ TRỊ ĐƠN HÀNG, THANH TOÁN, GHI CHÚ */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* BLOCK 1: GIÁ TRỊ ĐƠN HÀNG */}
              <div className="bg-white rounded-xl border border-zinc-200 p-3.5 space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                  <h4 className="font-bold text-xs text-zinc-900">Giá trị đơn hàng</h4>
                  <MoreVertical className="w-3.5 h-3.5 text-zinc-400 cursor-pointer" />
                </div>

                <div className="flex items-center space-x-4 text-[11px] text-zinc-600">
                  <label className="flex items-center space-x-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isFreeShipping}
                      onChange={(e) => setIsFreeShipping(e.target.checked)}
                      className="rounded text-blue-600"
                    />
                    <span>Miễn phí giao hàng</span>
                  </label>
                  <label className="flex items-center space-x-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlyChargeReturnFee}
                      onChange={(e) => setOnlyChargeReturnFee(e.target.checked)}
                      className="rounded text-blue-600"
                    />
                    <span>Chỉ thu phí nếu hoàn</span>
                  </label>
                </div>

                <div className="space-y-1.5 pt-1 text-xs">
                  <div className="flex justify-between items-center text-zinc-500">
                    <span>Tổng khối lượng đơn hàng:</span>
                    <div className="flex items-center space-x-1">
                      <input
                        type="number"
                        value={weightGrams}
                        onChange={(e) => setWeightGrams(Number(e.target.value) || 0)}
                        className="w-16 px-1.5 py-0.5 border border-zinc-200 rounded text-right tabular-nums text-xs font-semibold"
                      />
                      <span>(g)</span>
                    </div>
                  </div>

                  <div className="flex justify-between items-center text-zinc-500">
                    <span>Giảm giá:</span>
                    <div className="flex items-center space-x-1">
                      <input
                        type="number"
                        value={discount}
                        onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                        className="w-24 px-1.5 py-0.5 border border-zinc-200 rounded text-right tabular-nums text-xs font-semibold"
                      />
                      <span>đ</span>
                    </div>
                  </div>

                  <div className="flex justify-between items-center text-zinc-500">
                    <span>Phí vận chuyển:</span>
                    <div className="flex items-center space-x-1">
                      <input
                        type="number"
                        disabled={isFreeShipping}
                        value={isFreeShipping ? 0 : shippingFee}
                        onChange={(e) => setShippingFee(Number(e.target.value) || 0)}
                        className={`w-24 px-1.5 py-0.5 border border-zinc-200 rounded text-right tabular-nums text-xs font-semibold ${
                          isFreeShipping ? "bg-zinc-100 text-zinc-400" : "bg-white text-zinc-900"
                        }`}
                      />
                      <span>đ</span>
                    </div>
                  </div>

                  <div className="flex justify-between items-center text-zinc-500">
                    <span>Phụ thu:</span>
                    <div className="flex items-center space-x-1">
                      <input
                        type="number"
                        value={surcharge}
                        onChange={(e) => setSurcharge(Number(e.target.value) || 0)}
                        className="w-24 px-1.5 py-0.5 border border-zinc-200 rounded text-right tabular-nums text-xs font-semibold"
                      />
                      <span>đ</span>
                    </div>
                  </div>

                  <div className="flex justify-between items-center pt-2 border-t border-zinc-100 font-semibold text-zinc-700">
                    <span>Tổng số tiền:</span>
                    <span className="tabular-nums font-bold text-zinc-900">
                      {totalAmount.toLocaleString("vi-VN")} đ
                    </span>
                  </div>

                  {discount > 0 && (
                    <div className="flex justify-between items-center text-rose-600 font-medium text-[11px]">
                      <span>Giảm giá:</span>
                      <span className="tabular-nums">-{discount.toLocaleString("vi-VN")} đ</span>
                    </div>
                  )}

                  <div className="flex justify-between items-center pt-1 font-bold text-zinc-900 text-xs">
                    <span>Tiền cần thu:</span>
                    <span className="text-emerald-700 tabular-nums">
                      {totalAmount.toLocaleString("vi-VN")} đ
                    </span>
                  </div>
                </div>
              </div>

              {/* BLOCK 2 & 3: THANH TOÁN & GHI CHÚ */}
              <div className="space-y-3.5">
                {/* THANH TOÁN */}
                <div className="bg-white rounded-xl border border-zinc-200 p-3.5 space-y-2.5 shadow-2xs">
                  <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                    <h4 className="font-bold text-xs text-zinc-900">Thanh toán</h4>
                    <MoreVertical className="w-3.5 h-3.5 text-zinc-400 cursor-pointer" />
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between items-center text-zinc-600">
                      <span>Tiền chuyển khoản:</span>
                      <div className="flex items-center space-x-1">
                        <input
                          type="number"
                          value={transferAmount}
                          onChange={(e) => setTransferAmount(Number(e.target.value) || 0)}
                          className="w-24 px-1.5 py-0.5 border border-zinc-200 rounded text-right tabular-nums text-xs font-semibold"
                        />
                        <span>đ</span>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200/60 flex items-center justify-between">
                      <div className="flex items-center space-x-1 text-rose-700 font-bold text-xs">
                        <span className="w-3.5 h-3.5 rounded-full bg-rose-600 text-white flex items-center justify-center text-[9px]">
                          ×
                        </span>
                        <span>{codAmount === 0 ? "Đã thu đủ" : "Còn thiếu"}</span>
                      </div>
                      <span className="font-extrabold text-sm text-rose-700 tabular-nums">
                        {codAmount.toLocaleString("vi-VN")} đ
                      </span>
                    </div>
                  </div>
                </div>

                {/* GHI CHÚ */}
                <div className="bg-white rounded-xl border border-zinc-200 p-3.5 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-xs text-zinc-900">Ghi chú</h4>
                  </div>

                  {/* Subtabs: Nội bộ | Để in | Trao đổi */}
                  <div className="flex items-center space-x-1 bg-zinc-100 p-0.5 rounded-lg text-[11px] font-semibold">
                    <button
                      onClick={() => setNoteTab("INTERNAL")}
                      className={`flex-1 py-1 rounded-md transition-colors ${
                        noteTab === "INTERNAL" ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-600"
                      }`}
                    >
                      Nội bộ
                    </button>
                    <button
                      onClick={() => setNoteTab("PRINT")}
                      className={`flex-1 py-1 rounded-md transition-colors ${
                        noteTab === "PRINT" ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-600"
                      }`}
                    >
                      Để in
                    </button>
                    <button
                      onClick={() => setNoteTab("CHAT")}
                      className={`flex-1 py-1 rounded-md transition-colors ${
                        noteTab === "CHAT" ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-600"
                      }`}
                    >
                      Trao đổi
                    </button>
                  </div>

                  {noteTab === "INTERNAL" && (
                    <textarea
                      rows={2}
                      value={internalNote}
                      onChange={(e) => setInternalNote(e.target.value)}
                      placeholder="Viết ghi chú nội bộ hoặc /shortcut..."
                      className="w-full p-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs outline-hidden focus:bg-white resize-none"
                    />
                  )}

                  {noteTab === "PRINT" && (
                    <textarea
                      rows={2}
                      value={printNote}
                      onChange={(e) => setPrintNote(e.target.value)}
                      placeholder="Viết ghi chú in trên hóa đơn / gói hàng..."
                      className="w-full p-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs outline-hidden focus:bg-white resize-none"
                    />
                  )}

                  {noteTab === "CHAT" && (
                    <textarea
                      rows={2}
                      value={chatNote}
                      onChange={(e) => setChatNote(e.target.value)}
                      placeholder="Ghi chú trao đổi với nhân viên khác..."
                      className="w-full p-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs outline-hidden focus:bg-white resize-none"
                    />
                  )}

                  <div className="flex items-center justify-between text-[11px] pt-1 text-zinc-400">
                    <button className="flex items-center space-x-1 text-zinc-600 hover:text-zinc-900 px-2 py-0.5 border border-zinc-200 rounded hover:bg-zinc-50">
                      <Plus className="w-3 h-3" />
                      <span>Tải lên</span>
                    </button>
                    <span>Dùng / để chọn câu nhanh</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: STAFF, CUSTOMER, SHIPPING, LOGISTICS (4 cols) */}
          <div className="lg:col-span-4 space-y-3.5">
            {/* 1. THỜI GIAN & NHÂN VIÊN */}
            <div className="bg-white rounded-xl border border-zinc-200 p-3.5 space-y-2.5 shadow-2xs text-xs">
              <div className="flex justify-between items-center text-zinc-500">
                <span className="font-semibold text-zinc-700">Tạo lúc</span>
                <div className="flex items-center space-x-1 text-zinc-800 font-bold tabular-nums">
                  <Calendar className="w-3.5 h-3.5 text-zinc-400" />
                  <span>{createdAtStr}</span>
                </div>
              </div>

              <div className="flex justify-between items-center text-zinc-500">
                <span>NV đóng hàng</span>
                <select
                  value={packingStaff}
                  onChange={(e) => setPackingStaff(e.target.value)}
                  className="p-1 bg-zinc-50 border border-zinc-200 rounded-md text-xs font-medium text-zinc-800 outline-hidden w-40"
                >
                  <option value="">Chọn NV đóng hàng</option>
                  <option value="Nguyễn Văn A">Nguyễn Văn A</option>
                  <option value="Trần Thị B">Trần Thị B</option>
                  <option value="Lê Văn C">Lê Văn C</option>
                </select>
              </div>

              <div className="flex justify-between items-center text-zinc-500">
                <span>Nhân viên chăm sóc</span>
                <select
                  value={careStaff}
                  onChange={(e) => setCareStaff(e.target.value)}
                  className="p-1 bg-zinc-50 border border-zinc-200 rounded-md text-xs font-medium text-zinc-800 outline-hidden w-40"
                >
                  <option value="">Chọn NV chăm sóc</option>
                  <option value="Sale 1 (Trực tuyến)">Sale 1 (Trực tuyến)</option>
                  <option value="Sale 2 (Tư vấn)">Sale 2 (Tư vấn)</option>
                </select>
              </div>

              <div className="flex justify-between items-center text-zinc-500">
                <span>Marketer</span>
                <select
                  value={marketer}
                  onChange={(e) => setMarketer(e.target.value)}
                  className="p-1 bg-zinc-50 border border-zinc-200 rounded-md text-xs font-medium text-zinc-800 outline-hidden w-40"
                >
                  <option value="">Chọn Marketer</option>
                  <option value="MKT Team 1">MKT Team 1</option>
                  <option value="MKT Team 2">MKT Team 2</option>
                </select>
              </div>

              <button className="w-full py-1 bg-zinc-100 hover:bg-zinc-200 rounded-lg text-xs font-bold text-zinc-700 flex items-center justify-center space-x-1">
                <Plus className="w-3 h-3" />
                <span>Thêm thẻ</span>
              </button>
            </div>

            {/* 2. KHÁCH HÀNG */}
            <div className="bg-white rounded-xl border border-zinc-200 p-3.5 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                <h4 className="font-bold text-xs text-zinc-900">Khách hàng</h4>
                <div className="flex items-center space-x-2">
                  {/* Gender dropdown */}
                  <select
                    value={customerGender}
                    onChange={(e) => setCustomerGender(e.target.value as any)}
                    className="p-1 bg-zinc-100 border border-zinc-200 rounded text-xs font-semibold text-zinc-800 outline-hidden"
                  >
                    <option value="Nữ">Nữ</option>
                    <option value="Nam">Nam</option>
                    <option value="Khác">Khác</option>
                  </select>

                  {/* Indicator bar */}
                  <div className="w-10 h-2 rounded-full bg-emerald-500" title="Độ tin cậy khách tốt" />
                  <AlertTriangle className="w-3.5 h-3.5 text-zinc-400 cursor-pointer" />
                  <MoreVertical className="w-3.5 h-3.5 text-zinc-400 cursor-pointer" />
                </div>
              </div>

              {/* Editable Name & Phone */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="text-[10px] text-zinc-400 font-medium block mb-0.5">Tên khách</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Tên khách hàng"
                    className="w-full p-1.5 bg-zinc-50 border border-zinc-200 rounded-md font-semibold text-xs text-zinc-900 focus:bg-white focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-zinc-400 font-medium block mb-0.5">Số điện thoại</label>
                  <input
                    type="text"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="Số điện thoại"
                    className="w-full p-1.5 bg-zinc-50 border border-zinc-200 rounded-md font-semibold text-xs text-zinc-900 tabular-nums focus:bg-white focus:outline-hidden"
                  />
                </div>
              </div>

              {/* Editable Email & DOB */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="text-[10px] text-zinc-400 font-medium block mb-0.5">Địa chỉ email</label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="Địa chỉ email"
                    className="w-full p-1.5 bg-zinc-50 border border-zinc-200 rounded-md text-xs text-zinc-900 focus:bg-white focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-zinc-400 font-medium block mb-0.5">Ngày sinh</label>
                  <input
                    type="date"
                    value={customerDob}
                    onChange={(e) => setCustomerDob(e.target.value)}
                    className="w-full p-1.5 bg-zinc-50 border border-zinc-200 rounded-md text-xs text-zinc-900 focus:bg-white focus:outline-hidden"
                  />
                </div>
              </div>

              {/* Customer Profile Mini Card (Pancake style) */}
              <div className="p-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50/70 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <CustomerAvatar
                      name={customerName}
                      avatar={order.customerAvatar}
                      customerId={order.customerId}
                      sizeClassName="w-8 h-8"
                      showBadge={false}
                    />
                    <div>
                      <h5 className="font-bold text-xs text-zinc-900 leading-tight">{customerName}</h5>
                      <span className="text-[11px] text-zinc-600 font-mono">{customerPhone || "(Chưa có SĐT)"}</span>
                    </div>
                  </div>

                  <div className="flex items-center space-x-1.5">
                    {carrierSimBadge && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300">
                        {carrierSimBadge}
                      </span>
                    )}
                    <button title="Hủy liên kết khách" className="text-rose-500 hover:bg-rose-100 p-0.5 rounded">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="text-[11px] space-y-1 pt-1 border-t border-zinc-200/60">
                  <div className="text-zinc-500 flex items-center space-x-1">
                    <span>Ads:</span>
                    <span className="w-3.5 h-3.5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[8px] font-bold">
                      f
                    </span>
                    <span className="font-mono text-zinc-800">{order.adId || "12025283998730163"}</span>
                  </div>

                  <div className="flex justify-between items-center text-zinc-500">
                    <span>
                      Tổng: <strong className="text-zinc-800">0 đ</strong>
                    </span>
                    <span>
                      Thành công: <strong className="text-emerald-700">0/1 đơn</strong>
                    </span>
                  </div>

                  <div className="text-[10px] text-zinc-400">Lần mua cuối: Chưa có lịch sử mua hàng</div>
                </div>
              </div>
            </div>

            {/* 3. NHẬN HÀNG (RECIPIENT & ADDRESS) */}
            <div className="bg-white rounded-xl border border-zinc-200 p-3.5 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                <h4 className="font-bold text-xs text-zinc-900">Nhận hàng</h4>
                <div className="text-[11px] text-blue-600 flex items-center space-x-0.5">
                  <span className="truncate max-w-[200px]">1 - {detailAddress || provinceDistrictWard || "Chưa có địa chỉ"}</span>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>Dự kiến nhận hàng</span>
                <input
                  type="date"
                  value={expectedDeliveryDate}
                  onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                  className="p-1 bg-zinc-50 border border-zinc-200 rounded text-xs text-zinc-800"
                />
              </div>

              {/* Recipient Name & Phone */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="text-[10px] text-zinc-400 font-medium block mb-0.5">Tên người nhận</label>
                  <input
                    type="text"
                    value={receiverName}
                    onChange={(e) => setReceiverName(e.target.value)}
                    placeholder="Tên người nhận"
                    className="w-full p-1.5 bg-zinc-50 border border-zinc-200 rounded-md font-semibold text-xs text-zinc-900 focus:bg-white focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-zinc-400 font-medium block mb-0.5">SĐT người nhận</label>
                  <input
                    type="text"
                    value={receiverPhone}
                    onChange={(e) => setReceiverPhone(e.target.value)}
                    placeholder="SĐT người nhận"
                    className="w-full p-1.5 bg-zinc-50 border border-zinc-200 rounded-md font-semibold text-xs text-zinc-900 tabular-nums focus:bg-white focus:outline-hidden"
                  />
                </div>
              </div>

              {/* Detail Address */}
              <div>
                <label className="text-[10px] text-zinc-400 font-medium block mb-0.5">Địa chỉ giao hàng (Số nhà, đường, phường xã, tỉnh/thành)</label>
                <textarea
                  rows={2}
                  value={detailAddress}
                  onChange={(e) => setDetailAddress(e.target.value)}
                  placeholder="Nhập địa chỉ giao hàng cụ thể..."
                  className="w-full p-1.5 bg-zinc-50 border border-zinc-200 rounded-md text-xs text-zinc-900 focus:bg-white focus:outline-hidden resize-none leading-relaxed"
                />
              </div>

              {/* Province / District / Ward */}
              <div>
                <label className="text-[10px] text-zinc-400 font-medium block mb-0.5">Tỉnh/Thành, Quận/Huyện, Phường/Xã (Tùy chọn tách riêng)</label>
                <input
                  type="text"
                  value={provinceDistrictWard}
                  onChange={(e) => setProvinceDistrictWard(e.target.value)}
                  placeholder="Để trống nếu đã điền đầy đủ ở trên"
                  className="w-full p-1.5 bg-zinc-50 border border-zinc-200 rounded-md text-xs text-zinc-900 focus:bg-white focus:outline-hidden"
                />
              </div>
            </div>

            {/* 4. VẬN CHUYỂN */}
            <div className="bg-white rounded-xl border border-zinc-200 p-3.5 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                <h4 className="font-bold text-xs text-zinc-900">Vận chuyển</h4>
                <select
                  value={carrierProvider}
                  onChange={(e) => setCarrierProvider(e.target.value as CarrierProvider)}
                  className="p-1 bg-zinc-100 border border-zinc-200 rounded text-xs font-bold text-blue-800 outline-hidden"
                >
                  <option value="GHN">Giao Hàng Nhanh (GHN)</option>
                  <option value="GHTK">Giao Hàng Tiết Kiệm (GHTK)</option>
                  <option value="SPX">Shopee Xpress (SPX)</option>
                  <option value="VIETTEL_POST">Viettel Post</option>
                  <option value="JT_EXPRESS">J&T Express</option>
                </select>
              </div>

              <div className="flex justify-between items-center text-xs text-zinc-500">
                <span>Kích thước:</span>
                <span className="font-mono text-zinc-800 font-medium">0 x 0 x 0 (cm)</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="text-[10px] text-zinc-400 font-medium block mb-0.5">Mã vận đơn</label>
                  <input
                    type="text"
                    value={carrierTrackingCode}
                    onChange={(e) => setCarrierTrackingCode(e.target.value)}
                    placeholder="Mã vận đơn ĐVVC..."
                    className="w-full p-1.5 bg-zinc-50 border border-zinc-200 rounded-md font-mono text-xs text-zinc-900 focus:bg-white focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-zinc-400 font-medium block mb-0.5">Phí vận chuyển</label>
                  <input
                    type="number"
                    value={carrierFee}
                    onChange={(e) => setCarrierFee(Number(e.target.value) || 0)}
                    placeholder="0"
                    className="w-full p-1.5 bg-zinc-50 border border-zinc-200 rounded-md font-bold text-xs text-zinc-900 text-right tabular-nums focus:bg-white focus:outline-hidden"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 3. BOTTOM ACTION BAR (PANCAKE STYLE) */}
        <div className="bg-white border-t border-zinc-200 px-4 py-3 flex items-center justify-between shrink-0 shadow-lg">
          {/* Left: Tiền cần thu & COD (màu đỏ) */}
          <div className="flex items-center space-x-4">
            <span className="text-xs font-medium text-zinc-700">
              Tiền cần thu: <strong className="text-zinc-900">{totalAmount.toLocaleString("vi-VN")} đ</strong>
            </span>
            <span className="text-sm font-extrabold text-rose-600 tabular-nums">
              COD: {codAmount.toLocaleString("vi-VN")} đ
            </span>
          </div>

          {/* Right: Trạng thái, Chưa in, In (F4), Lưu (F2) */}
          <div className="flex items-center space-x-2.5">
            {/* Status Select Button */}
            <div className="relative">
              <button
                onClick={() => setIsStatusDropdownOpen(!isStatusDropdownOpen)}
                className="px-3 py-1.5 rounded-lg border border-teal-500 text-teal-800 bg-teal-50/60 font-bold text-xs flex items-center space-x-1.5 hover:bg-teal-100 transition-colors"
              >
                <span>
                  Trạng thái:{" "}
                  {status === "NEW"
                    ? "Mới"
                    : status === "CONFIRMED"
                    ? "Đã xác nhận"
                    : status === "PACKING"
                    ? "Đang đóng hàng"
                    : status === "SHIPPED"
                    ? "Đã gửi hàng"
                    : status === "DELIVERED"
                    ? "Đã nhận"
                    : status === "RETURNED"
                    ? "Đã hoàn"
                    : status}
                </span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>

              {isStatusDropdownOpen && (
                <div className="absolute right-0 bottom-full mb-1 w-44 bg-white border border-zinc-200 rounded-xl shadow-xl z-50 py-1 text-xs">
                  {[
                    { key: "NEW", label: "Mới" },
                    { key: "CONFIRMED", label: "Đã xác nhận" },
                    { key: "PACKING", label: "Đang đóng hàng" },
                    { key: "SHIPPED", label: "Đã gửi hàng" },
                    { key: "DELIVERED", label: "Đã nhận" },
                    { key: "RETURNED", label: "Đã hoàn" },
                  ].map((s) => (
                    <button
                      key={s.key}
                      onClick={() => {
                        setStatus(s.key as OrderStatus);
                        setIsStatusDropdownOpen(false);
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-zinc-100 font-medium text-zinc-800 flex items-center justify-between"
                    >
                      <span>{s.label}</span>
                      {status === s.key && <Check className="w-3.5 h-3.5 text-blue-600" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Chưa in / Đã in toggle button */}
            <button
              onClick={() => setIsPrinted(!isPrinted)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                isPrinted
                  ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                  : "bg-white text-zinc-600 border-zinc-300 hover:bg-zinc-50"
              }`}
            >
              {isPrinted ? "Đã in" : "Chưa in"}
            </button>

            {/* In (F4) */}
            <button
              onClick={() => window.print()}
              className="px-3.5 py-1.5 bg-zinc-100 hover:bg-zinc-200 border border-zinc-300 rounded-lg text-xs font-bold text-zinc-800 flex items-center space-x-1.5 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>In (F4)</span>
            </button>

            {/* Lưu (F2) Button */}
            <button
              onClick={handleSave}
              disabled={isSaving}
              className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white rounded-lg text-xs font-bold flex items-center space-x-1.5 shadow-xs transition-all cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? "Đang lưu..." : "Lưu (F2)"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
