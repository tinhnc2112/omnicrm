"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Plus, Minus, Trash2 } from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { CarrierProvider } from "@/types";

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
  } = useCrmStore();

  const [productSearch, setProductSearch] = useState("");
  const [createdOrderCode, setCreatedOrderCode] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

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

  if (!activeConv || !customer) {
    return (
      <div className="w-[30%] min-w-[320px] max-w-[380px] h-full bg-white flex items-center justify-center text-xs text-zinc-400">
        Chưa chọn khách hàng
      </div>
    );
  }

  const searchLower = productSearch.toLowerCase().trim();
  const filteredProducts = products.filter((p) => {
    if (!searchLower) return true;
    const matchName = p.name.toLowerCase().includes(searchLower);
    const matchSku = p.sku.toLowerCase().includes(searchLower);
    const matchVariant = (p.variants || []).some(
      (v) =>
        v.name.toLowerCase().includes(searchLower) ||
        v.sku.toLowerCase().includes(searchLower)
    );
    return matchName || matchSku || matchVariant;
  });

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const query = productSearch.trim().toLowerCase();
    if (!query) return;

    // 1. Khớp chính xác mã SKU của biến thể (VD: BH-100G, BT-200G, BO-100G, v.v.)
    for (const p of products) {
      if (p.variants && p.variants.length > 0) {
        const matchedVariant = p.variants.find(
          (v) => v.sku.toLowerCase() === query || v.name.toLowerCase() === query
        );
        if (matchedVariant) {
          addOrderItem(p, 1, matchedVariant);
          setProductSearch("");
          return;
        }
      }
      if (p.sku.toLowerCase() === query) {
        addOrderItem(p, 1, p.variants?.[0]);
        setProductSearch("");
        return;
      }
    }

    // 2. Khớp theo từ khóa chứa mã hoặc tên (VD: gõ 'BH' -> Bột hành 100g)
    for (const p of products) {
      if (p.variants && p.variants.length > 0) {
        const matchedVariant = p.variants.find(
          (v) =>
            v.sku.toLowerCase().includes(query) ||
            `${p.name} ${v.name}`.toLowerCase().includes(query)
        );
        if (matchedVariant) {
          addOrderItem(p, 1, matchedVariant);
          setProductSearch("");
          return;
        }
      }
      if (p.sku.toLowerCase().includes(query) || p.name.toLowerCase().includes(query)) {
        addOrderItem(p, 1, p.variants?.[0]);
        setProductSearch("");
        return;
      }
    }

    // 3. Fallback: Chọn mục đầu tiên trong danh sách đang lọc
    if (filteredProducts.length > 0) {
      const topP = filteredProducts[0];
      if (topP.variants && topP.variants.length > 0) {
        const v =
          topP.variants.find(
            (varItem) =>
              varItem.sku.toLowerCase().includes(query) ||
              varItem.name.toLowerCase().includes(query)
          ) || topP.variants[0];
        addOrderItem(topP, 1, v);
      } else {
        addOrderItem(topP, 1);
      }
      setProductSearch("");
    }
  };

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
    <div className="w-[30%] min-w-[320px] max-w-[380px] h-full bg-white flex flex-col select-none border-l border-[#e4e6eb]">
      {/* Tabs */}
      <div className="h-14 border-b border-[#e4e6eb] flex items-center px-3 bg-white space-x-1 shrink-0">
        <button
          onClick={() => setActiveRightTab("INFO")}
          className={`flex-1 py-1.5 text-xs rounded-lg transition-colors cursor-pointer font-semibold ${
            activeRightTab === "INFO"
              ? "bg-[#e7f3ff] text-[#0084ff]"
              : "text-[#65676b] hover:bg-[#f0f2f5]"
          }`}
        >
          Thông tin khách
        </button>
        <button
          onClick={() => setActiveRightTab("ORDER")}
          className={`flex-1 py-1.5 text-xs rounded-lg transition-colors cursor-pointer font-semibold ${
            activeRightTab === "ORDER"
              ? "bg-[#e7f3ff] text-[#0084ff]"
              : "text-[#65676b] hover:bg-[#f0f2f5]"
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
            <div>
              <label className="text-zinc-400 text-[11px] block mb-1">Tên khách hàng</label>
              <input
                type="text"
                value={customer.name}
                onChange={(e) => updateCustomer(customer.id, { name: e.target.value })}
                className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white focus:outline-hidden focus:border-zinc-400 text-zinc-900"
              />
            </div>

            <div>
              <label className="text-zinc-400 text-[11px] block mb-1">Số điện thoại</label>
              <input
                type="text"
                value={customer.phone}
                onChange={(e) => updateCustomer(customer.id, { phone: e.target.value })}
                placeholder="Nhập số điện thoại..."
                className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white focus:outline-hidden focus:border-zinc-400 text-zinc-900"
              />
            </div>

            <div>
              <label className="text-zinc-400 text-[11px] block mb-1">Địa chỉ giao hàng</label>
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
                className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white focus:outline-hidden focus:border-zinc-400 text-zinc-900"
              />
            </div>

            <div>
              <label className="text-zinc-400 text-[11px] block mb-1">Ghi chú khách hàng</label>
              <textarea
                rows={2}
                value={customer.notes || ""}
                onChange={(e) => updateCustomer(customer.id, { notes: e.target.value })}
                placeholder="Sở thích, lưu ý giao hàng..."
                className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white focus:outline-hidden focus:border-zinc-400 text-zinc-900"
              />
            </div>

            <button
              onClick={() => setActiveRightTab("ORDER")}
              className="w-full py-2 bg-zinc-900 hover:bg-zinc-800 text-white rounded text-xs font-medium cursor-pointer transition-colors"
            >
              Chuyển sang Tạo đơn hàng
            </button>
          </div>
        ) : (
          /* TAB 2: TẠO ĐƠN HÀNG */
          <div className="space-y-4 text-xs">
            {/* Customer Brief */}
            <div className="p-2.5 bg-zinc-50 border border-zinc-200 rounded space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="font-medium text-zinc-900">{customer.name}</span>
                <span className="text-zinc-600 font-medium">{customer.phone || "(Chưa có SĐT)"}</span>
              </div>
              <p className="text-[11px] text-zinc-500 truncate">
                {customer.fullAddress || customer.detailAddress || "(Chưa có địa chỉ)"}
              </p>
            </div>

            {/* Warehouse select */}
            <div>
              <label className="text-zinc-400 text-[11px] block mb-1">Kho xuất hàng</label>
              <select
                value={draftOrder.warehouseId}
                onChange={(e) => setDraftField("warehouseId", e.target.value)}
                className="w-full p-1.5 border border-zinc-200 rounded text-xs bg-white text-zinc-800 outline-hidden"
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
                <label className="text-zinc-400 text-[11px]">Chọn sản phẩm</label>
                <Link
                  href="/products"
                  className="text-[11px] text-zinc-500 hover:text-zinc-900 underline"
                >
                  + Thêm sản phẩm
                </Link>
              </div>

              {products.length === 0 ? (
                <div className="p-3 bg-zinc-50 border border-zinc-200 rounded text-center space-y-1.5">
                  <p className="text-zinc-500 text-[11px]">Chưa có sản phẩm nào trong kho</p>
                  <Link
                    href="/products"
                    className="inline-block px-2 py-1 bg-zinc-900 text-white rounded text-[11px] font-medium"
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
                    className="w-full p-1.5 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white focus:border-zinc-400 outline-hidden"
                  />
                  {productSearch && (
                    <div className="max-h-36 overflow-y-auto border border-zinc-200 rounded bg-white divide-y divide-zinc-100">
                      {filteredProducts.length === 0 ? (
                        <p className="p-2 text-zinc-400 text-center text-[11px]">
                          Không tìm thấy sản phẩm
                        </p>
                      ) : (
                        filteredProducts.map((p) => {
                          if (p.variants && p.variants.length > 0) {
                            return p.variants.map((v) => (
                              <div
                                key={`${p.id}_${v.id}`}
                                onClick={() => {
                                  addOrderItem(p, 1, v);
                                  setProductSearch("");
                                }}
                                className="p-2 hover:bg-zinc-50 cursor-pointer flex justify-between items-center transition-colors"
                              >
                                <div>
                                  <p className="font-medium text-zinc-900 text-[11px]">
                                    {p.name}{" "}
                                    <span className="text-blue-600 font-semibold">({v.name})</span>
                                  </p>
                                  <span className="text-[10px] text-zinc-400">SKU: {v.sku}</span>
                                </div>
                                <span className="font-medium text-zinc-800 text-[11px]">
                                  {Number(v.price).toLocaleString("vi-VN")}₫
                                </span>
                              </div>
                            ));
                          }

                          return (
                            <div
                              key={p.id}
                              onClick={() => {
                                addOrderItem(p);
                                setProductSearch("");
                              }}
                              className="p-2 hover:bg-zinc-50 cursor-pointer flex justify-between items-center transition-colors"
                            >
                              <div>
                                <p className="font-medium text-zinc-900 text-[11px]">{p.name}</p>
                                <span className="text-[10px] text-zinc-400">SKU: {p.sku}</span>
                              </div>
                              <span className="font-medium text-zinc-800 text-[11px]">
                                {p.basePrice.toLocaleString("vi-VN")}₫
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Selected Items Table */}
            {draftOrder.items.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-zinc-400 text-[11px] block">Sản phẩm đã chọn</label>
                <div className="border border-zinc-200 rounded divide-y divide-zinc-100">
                  {draftOrder.items.map((it, idx) => (
                    <div key={it.id} className="p-2 flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-zinc-900 truncate text-[11px]">
                          {it.productName}
                        </p>
                        <span className="text-[10px] text-zinc-500">
                          {it.unitPrice.toLocaleString("vi-VN")}₫
                        </span>
                      </div>

                      <div className="flex items-center space-x-1.5 shrink-0">
                        <button
                          onClick={() => updateOrderItemQty(idx, it.quantity - 1)}
                          className="w-5 h-5 rounded border border-zinc-200 flex items-center justify-center hover:bg-zinc-100 cursor-pointer"
                        >
                          <Minus className="w-2.5 h-2.5" />
                        </button>
                        <span className="text-xs font-medium w-4 text-center">
                          {it.quantity}
                        </span>
                        <button
                          onClick={() => updateOrderItemQty(idx, it.quantity + 1)}
                          className="w-5 h-5 rounded border border-zinc-200 flex items-center justify-center hover:bg-zinc-100 cursor-pointer"
                        >
                          <Plus className="w-2.5 h-2.5" />
                        </button>
                        <button
                          onClick={() => removeOrderItem(idx)}
                          className="text-zinc-400 hover:text-zinc-700 ml-1 cursor-pointer"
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
              <label className="text-zinc-400 text-[11px] block mb-1">Đơn vị vận chuyển</label>
              <select
                value={draftOrder.carrierProvider}
                onChange={(e) => setDraftField("carrierProvider", e.target.value as CarrierProvider)}
                className="w-full p-1.5 border border-zinc-200 rounded text-xs bg-white text-zinc-800 outline-hidden"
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
                <span className="font-medium text-zinc-800">
                  {subtotal.toLocaleString("vi-VN")}₫
                </span>
              </div>

              <div className="flex justify-between items-center text-zinc-500">
                <span>Phí giao hàng:</span>
                <input
                  type="number"
                  value={draftOrder.shippingFee}
                  onChange={(e) => setDraftField("shippingFee", Number(e.target.value) || 0)}
                  className="w-24 p-1 text-right border border-zinc-200 rounded text-xs bg-zinc-50"
                />
              </div>

              <div className="flex justify-between items-center text-zinc-500">
                <span>Giảm giá:</span>
                <input
                  type="number"
                  value={draftOrder.discount}
                  onChange={(e) => setDraftField("discount", Number(e.target.value) || 0)}
                  className="w-24 p-1 text-right border border-zinc-200 rounded text-xs bg-zinc-50"
                />
              </div>

              <div className="flex justify-between items-center pt-2 border-t border-zinc-200 font-medium">
                <span className="text-zinc-900">Tổng thu hộ (COD):</span>
                <span className="text-sm font-semibold text-zinc-900">
                  {codAmount.toLocaleString("vi-VN")}₫
                </span>
              </div>
            </div>

            {/* Submit button */}
            <button
              onClick={handleCreateOrder}
              disabled={isSubmitting || draftOrder.items.length === 0}
              className={`w-full py-2.5 rounded-lg text-xs font-bold transition-colors cursor-pointer shadow-xs ${
                draftOrder.items.length > 0 && !isSubmitting
                  ? "bg-[#0084ff] hover:bg-[#0073e6] text-white"
                  : "bg-[#f0f2f5] text-[#bcc0c4] cursor-not-allowed"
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
