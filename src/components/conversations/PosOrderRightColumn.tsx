"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import { Plus, Minus, Trash2, ExternalLink } from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { CarrierProvider } from "@/types";
import { CustomerAvatar } from "./CustomerAvatar";
import { getFacebookProfileOrSearchUrl, isPureNumericPsid } from "@/lib/facebookUrlHelper";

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
    removeOrderItem,
    submitCreateOrder,
    resolveCustomerFacebookProfile,
  } = useCrmStore();

  const [productSearch, setProductSearch] = useState("");
  const [createdOrderCode, setCreatedOrderCode] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResolvingProfile, setIsResolvingProfile] = useState(false);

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
        setTimeout(() => setCreatedOrderCode(null), 5000);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const carriers: { id: CarrierProvider; label: string }[] = [
    { id: "GHN", label: "Giao Hàng Nhanh (GHN)" },
    { id: "GHTK", label: "Giao Hàng Tiết Kiệm (GHTK)" },
    { id: "VIETTEL_POST", label: "Viettel Post" },
    { id: "SPX", label: "Shopee Xpress (SPX)" },
    { id: "JT_EXPRESS", label: "J&T Express" },
  ];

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
        <div className="p-2.5 bg-emerald-600 text-white text-xs font-semibold text-center">
          Đã tạo thành công đơn hàng: #{createdOrderCode}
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
            {/* Customer Brief */}
            <div className="p-3 bg-zinc-50 border border-zinc-200 rounded-lg space-y-1.5 text-xs">
              <div className="flex items-center space-x-2.5">
                <CustomerAvatar
                  name={customer.name}
                  avatar={customer.avatar}
                  customerId={customer.id}
                  fbProfileUrl={profileSearchUrl}
                  channelId={activeConv?.channelId}
                  sizeClassName="w-8 h-8"
                  iconSizeClassName="w-2.5 h-2.5"
                  showBadge={true}
                  clickable={true}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between items-center">
                    <span className="font-semibold text-zinc-900 truncate">{customer.name}</span>
                    <span className="text-zinc-600 font-medium tabular-nums">{customer.phone || "(Chưa có SĐT)"}</span>
                  </div>
                  <div className="mt-0.5">
                    <button
                      onClick={handleOpenProfile}
                      disabled={isResolvingProfile}
                      title="Mở trang cá nhân Facebook"
                      className="inline-flex items-center space-x-1 text-[11px] text-blue-600 hover:underline cursor-pointer"
                    >
                      <ExternalLink className={`w-2.5 h-2.5 ${isResolvingProfile ? "animate-spin" : ""}`} />
                      <span>{isResolvingProfile ? "Đang mở..." : "Trang cá nhân Facebook"}</span>
                    </button>
                  </div>
                </div>
              </div>
              <p className="text-xs text-zinc-500 truncate pt-1 border-t border-zinc-200/60">
                {customer.fullAddress || customer.detailAddress || "(Chưa có địa chỉ)"}
              </p>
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

            {/* Selected Items Table */}
            {draftOrder.items.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-zinc-500 text-xs block">Sản phẩm đã chọn</label>
                <div className="border border-zinc-200 rounded-lg divide-y divide-zinc-100 overflow-hidden">
                  {draftOrder.items.map((it, idx) => (
                    <div key={it.id} className="p-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-zinc-900 truncate text-xs">
                          {it.productName}
                        </p>
                        <span className="text-xs text-zinc-500 tabular-nums">
                          {it.unitPrice.toLocaleString("vi-VN")}₫
                        </span>
                      </div>

                      <div className="flex items-center space-x-1.5 shrink-0">
                        <button
                          onClick={() => updateOrderItemQty(idx, it.quantity - 1)}
                          className="w-6 h-6 rounded-md border border-zinc-200 flex items-center justify-center hover:bg-zinc-100 active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="text-xs font-semibold w-5 text-center tabular-nums">
                          {it.quantity}
                        </span>
                        <button
                          onClick={() => updateOrderItemQty(idx, it.quantity + 1)}
                          className="w-6 h-6 rounded-md border border-zinc-200 flex items-center justify-center hover:bg-zinc-100 active:scale-[0.98] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => removeOrderItem(idx)}
                          className="text-zinc-400 hover:text-rose-600 ml-1 p-1 cursor-pointer active:scale-[0.98] transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Shipping Carrier */}
            <div>
              <label className="text-zinc-500 text-xs block mb-1">Đơn vị vận chuyển</label>
              <select
                value={draftOrder.carrierProvider}
                onChange={(e) => setDraftField("carrierProvider", e.target.value as CarrierProvider)}
                className="w-full p-2 border border-zinc-200 rounded-lg text-xs bg-white text-zinc-800 outline-hidden"
              >
                {carriers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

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
    </div>
  );
}
