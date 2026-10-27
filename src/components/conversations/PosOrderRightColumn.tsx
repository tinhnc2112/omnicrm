"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import { Plus, Minus, Trash2, ExternalLink, Edit, X, User, Phone, MapPin } from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { CarrierProvider, Order, Product, ProductVariant } from "@/types";
import { CustomerAvatar } from "./CustomerAvatar";
import { getFacebookProfileOrSearchUrl, isPureNumericPsid } from "@/lib/facebookUrlHelper";
import { OrderPancakeDetailModal } from "../modals/OrderPancakeDetailModal";

export function PosOrderRightColumn() {
  const {
    conversations,
    selectedConversationId,
    customers,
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
    resolveCustomerFacebookProfile,
  } = useCrmStore();

  const [productSearch, setProductSearch] = useState("");
  const [createdOrderCode, setCreatedOrderCode] = useState<string | null>(null);
  const [viewingOrder, setViewingOrder] = useState<Order | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResolvingProfile, setIsResolvingProfile] = useState(false);

  // Modal chỉnh sửa thông tin khách hàng
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [modalCustomerName, setModalCustomerName] = useState("");
  const [modalCustomerPhone, setModalCustomerPhone] = useState("");
  const [modalCustomerAddress, setModalCustomerAddress] = useState("");
  const [modalCustomerNotes, setModalCustomerNotes] = useState("");

  const openCustomerModal = () => {
    if (!customer) return;
    setModalCustomerName(customer.name || "");
    setModalCustomerPhone(customer.phone || "");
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

  const activeConv =
    conversations.find((c) => c.id === selectedConversationId) || conversations[0];
  const customer = activeConv
    ? customers[activeConv.customerId] || {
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

  const profileSearchUrl = getFacebookProfileOrSearchUrl(
    customer?.fbProfileUrl || activeConv?.customerFbProfileUrl,
    customer?.name
  );

  const handleOpenProfile = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (!customer) return;

    if (
      customer.fbProfileUrl &&
      !customer.fbProfileUrl.includes("search/people") &&
      !isPureNumericPsid(customer.fbProfileUrl)
    ) {
      window.open(customer.fbProfileUrl, "_blank", "noopener,noreferrer");
      return;
    }

    const newTab = window.open("about:blank", "_blank");
    setIsResolvingProfile(true);

    try {
      const threadMatch = activeConv?.customerFbThreadUrl?.match(/\/inbox\/(\d+)/);
      const threadId = threadMatch ? threadMatch[1] : undefined;
      const pageId = activeConv?.channelId ? activeConv.channelId.replace(/^fb_/, "") : undefined;

      const resolvedUrl = await resolveCustomerFacebookProfile({
        customerId: customer.id,
        pageId,
        threadId,
        customerPsid: customer.fbUserPsid,
        customerName: customer.name,
      });

      if (newTab) {
        newTab.location.href = resolvedUrl;
      } else {
        window.open(resolvedUrl, "_blank", "noopener,noreferrer");
      }
    } catch {
      if (newTab) newTab.location.href = profileSearchUrl;
      else window.open(profileSearchUrl, "_blank", "noopener,noreferrer");
    } finally {
      setIsResolvingProfile(false);
    }
  };

  if (!activeConv || !customer) {
    return (
      <div className="w-[30%] min-w-[320px] max-w-[380px] h-full bg-white flex items-center justify-center text-xs text-zinc-400">
        Chưa chọn khách hàng
      </div>
    );
  }

  const subtotal = draftOrder.items.reduce((acc, item) => acc + item.totalPrice, 0);
  const effectiveShipping = draftOrder.isFreeShipping ? 0 : draftOrder.shippingFee;
  const totalAmount = Math.max(0, subtotal + effectiveShipping - draftOrder.discount);
  const codAmount = draftOrder.isPaid ? 0 : totalAmount;

  const handleCreateOrder = async () => {
    setIsSubmitting(true);
    try {
      const order = await submitCreateOrder(customer);
      if (order) {
        setCreatedOrderCode(order.code || (order as any).orderCode);
        setViewingOrder(order);
        setTimeout(() => setCreatedOrderCode(null), 8000);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-[30%] min-w-[320px] max-w-[380px] h-full bg-white flex flex-col select-none border-l border-zinc-200">
      {/* Tabs */}
      <div className="h-14 border-b border-zinc-200 flex items-center px-3 bg-white space-x-1 shrink-0">
        <button
          onClick={() => setActiveRightTab("INFO")}
          className={`flex-1 py-1.5 text-xs rounded-lg active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer font-medium ${
            activeRightTab === "INFO"
              ? "bg-zinc-900 text-white font-semibold"
              : "text-zinc-600 hover:bg-zinc-100"
          }`}
        >
          Thông tin khách
        </button>
        <button
          onClick={() => setActiveRightTab("ORDER")}
          className={`flex-1 py-1.5 text-xs rounded-lg active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer font-medium ${
            activeRightTab === "ORDER"
              ? "bg-zinc-900 text-white font-semibold"
              : "text-zinc-600 hover:bg-zinc-100"
          }`}
        >
          Tạo đơn POS {draftOrder.items.length > 0 && `(${draftOrder.items.length})`}
        </button>
      </div>

      {createdOrderCode && (
        <div
          onClick={() => setViewingOrder(viewingOrder)}
          className="p-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold text-center cursor-pointer flex items-center justify-center space-x-1.5 transition-colors"
          title="Bấm để mở và sửa toàn bộ thông tin chi tiết đơn hàng chuẩn Pancake"
        >
          <span>Đã tạo thành công đơn: #{createdOrderCode} (Bấm xem chi tiết)</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </div>
      )}

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {activeRightTab === "INFO" ? (
          /* TAB 1: THÔNG TIN KHÁCH */
          <div className="space-y-3.5 text-xs">
            {/* Customer Avatar & Profile Link Card */}
            <div className="p-3 bg-zinc-50 border border-zinc-200/80 rounded-xl flex items-center space-x-3">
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
                <h4 className="font-semibold text-zinc-900 truncate text-sm">
                  {customer.name}
                </h4>
                <div className="mt-1.5">
                  <button
                    onClick={handleOpenProfile}
                    disabled={isResolvingProfile}
                    title="Mở trực tiếp trang cá nhân Facebook của khách hàng"
                    className="inline-flex items-center space-x-1 text-xs text-blue-600 hover:text-blue-700 bg-blue-50/80 hover:bg-blue-100/80 px-2.5 py-1 rounded-md border border-blue-200/60 font-medium transition-colors cursor-pointer active:scale-[0.98]"
                  >
                    <ExternalLink className={`w-3 h-3 ${isResolvingProfile ? "animate-spin" : ""}`} />
                    <span>{isResolvingProfile ? "Đang mở..." : "Mở trang cá nhân Facebook"}</span>
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label className="text-zinc-500 text-xs block mb-1">Tên khách hàng</label>
              <input
                type="text"
                value={customer.name}
                onChange={(e) => updateCustomer(customer.id, { name: e.target.value })}
                className="w-full p-2 border border-zinc-200 rounded-lg text-xs bg-zinc-50 focus:bg-white focus:outline-hidden focus:border-zinc-400 text-zinc-900 transition-colors"
              />
            </div>

            <div>
              <label className="text-zinc-500 text-xs block mb-1">Số điện thoại</label>
              <input
                type="text"
                value={customer.phone}
                onChange={(e) => updateCustomer(customer.id, { phone: e.target.value })}
                placeholder="Nhập số điện thoại..."
                className="w-full p-2 border border-zinc-200 rounded-lg text-xs bg-zinc-50 focus:bg-white focus:outline-hidden focus:border-zinc-400 text-zinc-900 tabular-nums transition-colors"
              />
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-zinc-500 text-xs">Link Facebook cá nhân</label>
                {customer.fbProfileUrl && !customer.fbProfileUrl.includes("search/people") && (
                  <span className="text-[10px] text-emerald-600 font-medium">✓ Đã lưu link trực tiếp</span>
                )}
              </div>
              <input
                type="text"
                value={customer.fbProfileUrl && !customer.fbProfileUrl.includes("search/people") ? customer.fbProfileUrl : ""}
                onChange={(e) => updateCustomer(customer.id, { fbProfileUrl: e.target.value })}
                placeholder="Dán link facebook cá nhân (VD: https://facebook.com/username)..."
                className="w-full p-2 border border-zinc-200 rounded-lg text-xs bg-zinc-50 focus:bg-white focus:outline-hidden focus:border-zinc-400 text-zinc-900 transition-colors"
              />
            </div>

            <div>
              <label className="text-zinc-500 text-xs block mb-1">Địa chỉ giao hàng</label>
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
                className="w-full p-2 border border-zinc-200 rounded-lg text-xs bg-zinc-50 focus:bg-white focus:outline-hidden focus:border-zinc-400 text-zinc-900 transition-colors"
              />
            </div>

            <div>
              <label className="text-zinc-500 text-xs block mb-1">Ghi chú khách hàng</label>
              <textarea
                rows={2}
                value={customer.notes || ""}
                onChange={(e) => updateCustomer(customer.id, { notes: e.target.value })}
                placeholder="Sở thích, lưu ý giao hàng..."
                className="w-full p-2 border border-zinc-200 rounded-lg text-xs bg-zinc-50 focus:bg-white focus:outline-hidden focus:border-zinc-400 text-zinc-900 transition-colors"
              />
            </div>

            <button
              onClick={() => setActiveRightTab("ORDER")}
              className="w-full py-2 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-lg text-xs font-semibold cursor-pointer transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            >
              Chuyển sang Tạo đơn hàng
            </button>
          </div>
        ) : (
          /* TAB 2: TẠO ĐƠN HÀNG */
          <div className="space-y-4 text-xs">
            {/* Customer Box in POS: Direct editing + Click to open detailed modal */}
            <div className="p-3 bg-zinc-50 border border-zinc-200 rounded-xl space-y-2.5 text-xs">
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
                    <span className="font-bold text-zinc-900 group-hover:text-blue-600 transition-colors flex items-center space-x-1">
                      <span className="truncate max-w-[140px]">{customer.name}</span>
                      <Edit className="w-3 h-3 text-zinc-400 group-hover:text-blue-600 shrink-0" />
                    </span>
                    <span className="text-[10px] text-blue-600 font-medium">Bấm để sửa chi tiết</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={openCustomerModal}
                  className="px-2 py-1 bg-white hover:bg-zinc-100 border border-zinc-200 rounded-md text-[11px] font-semibold text-zinc-700 flex items-center space-x-1 cursor-pointer transition-colors shadow-2xs"
                >
                  <Edit className="w-3 h-3 text-blue-600" />
                  <span>Sửa</span>
                </button>
              </div>

              {/* Direct editable inputs for Name, Phone, and Address in POS */}
              <div className="space-y-1.5 pt-1.5 border-t border-zinc-200/80">
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="text-[10px] text-zinc-500 font-semibold block mb-0.5">Tên khách</label>
                    <input
                      type="text"
                      value={customer.name}
                      onChange={(e) => updateCustomer(customer.id, { name: e.target.value })}
                      placeholder="Tên khách hàng..."
                      className="w-full px-2 py-1 bg-white border border-zinc-200 rounded-md text-xs font-semibold text-zinc-900 focus:outline-hidden focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-zinc-500 font-semibold block mb-0.5">Số điện thoại</label>
                    <input
                      type="text"
                      value={customer.phone}
                      onChange={(e) => updateCustomer(customer.id, { phone: e.target.value })}
                      placeholder="Số điện thoại..."
                      className="w-full px-2 py-1 bg-white border border-zinc-200 rounded-md text-xs font-semibold text-zinc-900 tabular-nums focus:outline-hidden focus:border-blue-500"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[10px] text-zinc-500 font-semibold block mb-0.5">Địa chỉ giao hàng</label>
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
                    className="w-full px-2 py-1 bg-white border border-zinc-200 rounded-md text-xs text-zinc-900 focus:outline-hidden focus:border-blue-500 resize-none leading-relaxed"
                  />
                </div>
              </div>
            </div>

            {/* Warehouse select */}
            <div>
              <label className="text-zinc-500 text-xs block mb-1">Kho xuất hàng</label>
              <select
                value={draftOrder.warehouseId}
                onChange={(e) => setDraftField("warehouseId", e.target.value)}
                className="w-full p-2 border border-zinc-200 rounded-lg text-xs bg-white text-zinc-800 outline-hidden"
              >
                {warehouses.length === 0 ? (
                  <option value="">Kho mặc định</option>
                ) : (
                  warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} {w.isDefault ? "(Mặc định)" : ""}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Product Search & Select */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-zinc-500 text-xs">Chọn sản phẩm</label>
                <Link
                  href="/products"
                  className="text-xs text-blue-600 hover:text-blue-700 font-medium underline"
                >
                  + Thêm sản phẩm
                </Link>
              </div>

              {products.length === 0 ? (
                <div className="p-3 bg-zinc-50 border border-zinc-200 rounded-lg text-center space-y-1.5">
                  <p className="text-zinc-500 text-xs">Chưa có sản phẩm nào trong kho</p>
                  <Link
                    href="/products"
                    className="inline-block px-3 py-1.5 bg-zinc-900 text-white rounded-lg text-xs font-semibold"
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
                    className="w-full p-2 border border-zinc-200 rounded-lg text-xs bg-zinc-50 focus:bg-white focus:border-zinc-400 outline-hidden font-medium transition-colors"
                  />
                  {productSearch && (
                    <div className="max-h-56 overflow-y-auto border border-zinc-200 rounded-lg bg-white divide-y divide-zinc-100 shadow-md">
                      {matchingItems.length === 0 ? (
                        <p className="p-3 text-zinc-400 text-center text-xs">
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
                            className={`p-2.5 hover:bg-blue-50 cursor-pointer flex justify-between items-center transition-colors ${
                              idx === 0 ? "bg-zinc-50/80" : ""
                            }`}
                          >
                            <div className="min-w-0 pr-2">
                              <p className="font-semibold text-zinc-900 text-xs truncate">
                                {item.displayName}
                              </p>
                              <div className="flex items-center space-x-2 mt-0.5 text-[11px] text-zinc-500">
                                <span className="font-mono bg-zinc-100 px-1 py-0.2 rounded text-zinc-700">
                                  {item.sku}
                                </span>
                                {item.stock !== undefined && (
                                  <span>Tồn: <strong className="text-zinc-700">{item.stock}</strong></span>
                                )}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="font-bold text-zinc-900 text-xs tabular-nums block">
                                {Number(item.price).toLocaleString("vi-VN")}₫
                              </span>
                              {idx === 0 && (
                                <span className="text-[10px] text-blue-600 bg-blue-100/60 px-1.5 py-0.5 rounded font-medium">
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
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-zinc-600 text-xs font-semibold">
                    Sản phẩm trong đơn ({draftOrder.items.length})
                  </label>
                  <span className="text-[10px] text-blue-600 font-medium">Bấm vào ô giá để sửa</span>
                </div>
                <div className="border border-zinc-200 rounded-xl divide-y divide-zinc-100 overflow-hidden bg-white shadow-2xs">
                  {draftOrder.items.map((it, idx) => (
                    <div key={it.id} className="p-2.5 space-y-2 hover:bg-zinc-50/50 transition-colors">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-zinc-900 truncate text-xs">
                            {it.productName}
                          </p>
                          {it.sku && (
                            <span className="text-[10px] font-mono text-zinc-400 bg-zinc-100 px-1 py-0.2 rounded mt-0.5 inline-block">
                              Mã: {it.sku}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => removeOrderItem(idx)}
                          className="text-zinc-400 hover:text-rose-600 p-1 cursor-pointer transition-colors"
                          title="Xóa khỏi đơn"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Row: Editable Unit Price, Quantity, Line Total */}
                      <div className="flex items-center justify-between gap-1 pt-1 border-t border-zinc-100">
                        {/* Editable Unit Price */}
                        <div className="flex items-center space-x-1">
                          <span className="text-[11px] text-zinc-400 font-medium">Giá:</span>
                          <div className="relative">
                            <input
                              type="number"
                              min="0"
                              step="1000"
                              value={it.unitPrice}
                              onChange={(e) => updateOrderItemPrice(idx, Number(e.target.value) || 0)}
                              className="w-20 px-1.5 py-1 border border-zinc-300 rounded text-xs font-bold text-zinc-900 bg-white text-right tabular-nums focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                              title="Bấm vào để chỉnh sửa giá tiền sản phẩm này"
                            />
                          </div>
                          <span className="text-xs text-zinc-500 font-bold">₫</span>
                        </div>

                        {/* Quantity Controls */}
                        <div className="flex items-center space-x-1">
                          <button
                            type="button"
                            onClick={() => updateOrderItemQty(idx, it.quantity - 1)}
                            className="w-6 h-6 rounded border border-zinc-200 flex items-center justify-center hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer"
                          >
                            <Minus className="w-3 h-3 text-zinc-600" />
                          </button>
                          <input
                            type="number"
                            min="1"
                            value={it.quantity}
                            onChange={(e) => updateOrderItemQty(idx, Math.max(1, Number(e.target.value) || 1))}
                            className="w-9 h-6 border border-zinc-200 rounded text-center text-xs font-bold text-zinc-900 tabular-nums focus:outline-hidden focus:border-blue-500"
                          />
                          <button
                            type="button"
                            onClick={() => updateOrderItemQty(idx, it.quantity + 1)}
                            className="w-6 h-6 rounded border border-zinc-200 flex items-center justify-center hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer"
                          >
                            <Plus className="w-3 h-3 text-zinc-600" />
                          </button>
                        </div>

                        {/* Line Total */}
                        <div className="text-right pl-1">
                          <span className="text-xs font-bold text-blue-700 tabular-nums">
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
            <div className="space-y-2 pt-2 border-t border-zinc-200 text-xs">
              <div className="flex justify-between text-zinc-500">
                <span>Tiền hàng:</span>
                <span className="font-semibold text-zinc-800 tabular-nums">
                  {subtotal.toLocaleString("vi-VN")}₫
                </span>
              </div>

              <div className="flex justify-between items-center text-zinc-500">
                <span>Phí giao hàng:</span>
                <input
                  type="number"
                  value={draftOrder.shippingFee}
                  onChange={(e) => setDraftField("shippingFee", Number(e.target.value) || 0)}
                  className="w-24 p-1.5 text-right border border-zinc-200 rounded-lg text-xs bg-zinc-50 tabular-nums font-medium"
                />
              </div>

              <div className="flex justify-between items-center text-zinc-500">
                <span>Giảm giá:</span>
                <input
                  type="number"
                  value={draftOrder.discount}
                  onChange={(e) => setDraftField("discount", Number(e.target.value) || 0)}
                  className="w-24 p-1.5 text-right border border-zinc-200 rounded-lg text-xs bg-zinc-50 tabular-nums font-medium"
                />
              </div>

              <div className="flex justify-between items-center pt-2 border-t border-zinc-200 font-medium">
                <span className="text-zinc-900 font-semibold">Tổng thu hộ (COD):</span>
                <span className="text-sm font-bold text-zinc-900 tabular-nums">
                  {codAmount.toLocaleString("vi-VN")}₫
                </span>
              </div>
            </div>

            {/* Submit button */}
            <button
              onClick={handleCreateOrder}
              disabled={isSubmitting || draftOrder.items.length === 0}
              className={`w-full py-2.5 rounded-lg text-xs font-semibold active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer shadow-xs ${
                draftOrder.items.length > 0 && !isSubmitting
                  ? "bg-zinc-900 hover:bg-zinc-800 text-white"
                  : "bg-zinc-100 text-zinc-400 cursor-not-allowed"
              }`}
            >
              {isSubmitting ? "Đang lưu đơn hàng..." : "Lưu / Tạo đơn hàng"}
            </button>
          </div>
        )}
      </div>

      {/* Modal Chỉnh Sửa Chi Tiết Thông Tin Khách Hàng */}
      {isCustomerModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-zinc-200 w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between bg-zinc-50/70">
              <div className="flex items-center space-x-2">
                <User className="w-4 h-4 text-blue-600" />
                <h3 className="font-bold text-sm text-zinc-900">
                  Chỉnh sửa thông tin khách hàng
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCustomerModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-600 p-1 rounded-lg hover:bg-zinc-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveCustomerModal} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Tên khách hàng <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={modalCustomerName}
                    onChange={(e) => setModalCustomerName(e.target.value)}
                    placeholder="Nhập họ và tên..."
                    className="w-full pl-8 pr-3 py-2 bg-white border border-zinc-300 rounded-lg text-xs font-semibold text-zinc-900 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Số điện thoại <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={modalCustomerPhone}
                    onChange={(e) => setModalCustomerPhone(e.target.value)}
                    placeholder="Ví dụ: 0987654321..."
                    className="w-full pl-8 pr-3 py-2 bg-white border border-zinc-300 rounded-lg text-xs font-semibold text-zinc-900 tabular-nums focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Địa chỉ nhận hàng đầy đủ
                </label>
                <textarea
                  rows={3}
                  value={modalCustomerAddress}
                  onChange={(e) => setModalCustomerAddress(e.target.value)}
                  placeholder="Số nhà, tên đường, phường/xã, quận/huyện, tỉnh/thành phố..."
                  className="w-full p-2.5 bg-white border border-zinc-300 rounded-lg text-xs text-zinc-900 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-none leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Ghi chú khách hàng
                </label>
                <textarea
                  rows={2}
                  value={modalCustomerNotes}
                  onChange={(e) => setModalCustomerNotes(e.target.value)}
                  placeholder="Ghi chú về khách (giờ nhận hàng, dặn dò ship...)"
                  className="w-full p-2.5 bg-white border border-zinc-300 rounded-lg text-xs text-zinc-900 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-none"
                />
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setIsCustomerModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 rounded-lg cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white text-xs font-semibold rounded-lg shadow-xs cursor-pointer transition-all"
                >
                  Lưu thay đổi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Chỉnh Sửa Chi Tiết Toàn Diện Đơn Hàng Chuẩn Pancake */}
      <OrderPancakeDetailModal
        isOpen={!!viewingOrder}
        order={viewingOrder}
        onClose={() => setViewingOrder(null)}
      />
    </div>
  );
}
