"use client";

import React, { useState } from "react";
import {
  User,
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  Sparkles,
  Phone,
  Truck,
  CheckCircle2,
  AlertTriangle,
  Building2,
  FileText,
  BadgePercent,
  Check,
} from "lucide-react";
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
    addComboItem,
    updateOrderItemQty,
    removeOrderItem,
    submitCreateOrder,
  } = useCrmStore();

  const [productSearch, setProductSearch] = useState("");
  const [orderCreatedSuccessCode, setOrderCreatedSuccessCode] = useState<string | null>(null);

  const activeConv = conversations.find((c) => c.id === selectedConversationId);
  const customer = activeConv ? customers[activeConv.customerId] : null;

  if (!activeConv || !customer) {
    return (
      <div className="w-[30%] min-w-[340px] max-w-[420px] h-full bg-white flex items-center justify-center text-xs text-gray-400">
        Chưa chọn khách hàng
      </div>
    );
  }

  // Filter products for dropdown
  const filteredProducts = products.filter(
    (p) =>
      p.name.toLowerCase().includes(productSearch.toLowerCase()) ||
      p.sku.toLowerCase().includes(productSearch.toLowerCase())
  );

  // Financial calculations
  const subtotal = draftOrder.items.reduce((acc, item) => acc + item.totalPrice, 0);
  const effectiveShipping = draftOrder.isFreeShipping ? 0 : draftOrder.shippingFee;
  const totalAmount = Math.max(0, subtotal + effectiveShipping - draftOrder.discount);
  const codAmount = draftOrder.isPaid ? 0 : totalAmount;

  const handleCreateOrder = () => {
    const created = submitCreateOrder();
    if (created) {
      setOrderCreatedSuccessCode(created.code);
      setTimeout(() => setOrderCreatedSuccessCode(null), 5000);
    }
  };

  const carrierList: { id: CarrierProvider; label: string; fee: string; logo: string }[] = [
    { id: "GHN", label: "Giao Hàng Nhanh", fee: "22.000₫", logo: "🚀 GHN" },
    { id: "GHTK", label: "Giao Hàng Tiết Kiệm", fee: "24.000₫", logo: "📦 GHTK" },
    { id: "SPX", label: "Shopee Xpress", fee: "19.000₫", logo: "⚡ SPX" },
    { id: "VIETTEL_POST", label: "Viettel Post", fee: "25.000₫", logo: "📮 Viettel" },
    { id: "JT_EXPRESS", label: "J&T Express", fee: "23.000₫", logo: "🚛 J&T" },
  ];

  return (
    <div className="w-[32%] min-w-[350px] max-w-[440px] h-full bg-white flex flex-col overflow-hidden text-xs select-none">
      {/* 1. Tab Switcher Header */}
      <div className="flex items-center border-b border-gray-200 bg-gray-50/70 p-1.5 shrink-0">
        <button
          onClick={() => setActiveRightTab("ORDER")}
          className={`flex-1 py-1.5 font-bold rounded text-xs transition-all flex items-center justify-center space-x-1.5 ${
            activeRightTab === "ORDER"
              ? "bg-white text-blue-600 shadow-xs border border-gray-200"
              : "text-gray-500 hover:text-gray-900"
          }`}
        >
          <ShoppingBag className="w-3.5 h-3.5" />
          <span>Tạo đơn hàng (#POS)</span>
        </button>

        <button
          onClick={() => setActiveRightTab("INFO")}
          className={`flex-1 py-1.5 font-bold rounded text-xs transition-all flex items-center justify-center space-x-1.5 ${
            activeRightTab === "INFO"
              ? "bg-white text-blue-600 shadow-xs border border-gray-200"
              : "text-gray-500 hover:text-gray-900"
          }`}
        >
          <User className="w-3.5 h-3.5" />
          <span>Thông tin Khách</span>
        </button>
      </div>

      {/* Success Notification Banner */}
      {orderCreatedSuccessCode && (
        <div className="bg-emerald-600 text-white p-2.5 flex items-center justify-between text-xs animate-in fade-in duration-300">
          <div className="flex items-center space-x-1.5 font-bold">
            <CheckCircle2 className="w-4 h-4 text-emerald-200" />
            <span>Tạo đơn {orderCreatedSuccessCode} thành công! Đã đẩy sang {draftOrder.carrierProvider}.</span>
          </div>
        </div>
      )}

      {/* 2. Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3.5 divide-y divide-gray-100">
        {/* ================= KHỐI KHÁCH HÀNG ================= */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-extrabold text-gray-800 flex items-center space-x-1.5">
              <User className="w-3.5 h-3.5 text-blue-600" />
              <span>Khách hàng & Địa chỉ</span>
            </span>

            {/* Carrier phone badge */}
            {customer.carrier && (
              <span className="px-1.5 py-0.5 rounded font-bold text-[10px] bg-blue-100 text-blue-800 border border-blue-200">
                {customer.carrier}
              </span>
            )}
          </div>

          {/* Bad Report / Order Stats Pill */}
          <div className="bg-gray-50 rounded-md p-2 border border-gray-200 flex items-center justify-between text-[11px]">
            <div>
              <span className="text-gray-500">Lịch sử: </span>
              <strong className="text-gray-800">{customer.totalOrders} đơn</strong>
              <span className="text-gray-400"> ({(customer.totalSpent / 1000).toFixed(0)}k)</span>
            </div>
            <div className="flex items-center space-x-1 text-emerald-700 font-semibold">
              <CheckCircle2 className="w-3 h-3 text-emerald-500" />
              <span>Tỷ lệ nhận: 100%</span>
            </div>
          </div>

          {/* Name & Phone inputs */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-semibold text-gray-500 block mb-0.5">Tên người nhận</label>
              <input
                type="text"
                value={customer.name}
                onChange={(e) => updateCustomer(customer.id, { name: e.target.value })}
                className="w-full px-2 py-1 bg-white border border-gray-200 rounded text-xs focus:ring-1 focus:ring-blue-500 outline-hidden font-medium"
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold text-gray-500 block mb-0.5">Số điện thoại</label>
              <input
                type="text"
                value={customer.phone}
                onChange={(e) => updateCustomer(customer.id, { phone: e.target.value })}
                className="w-full px-2 py-1 bg-amber-50/50 border border-amber-300 rounded text-xs font-bold text-gray-900 focus:ring-1 focus:ring-amber-500 outline-hidden"
              />
            </div>
          </div>

          {/* Location Dropdowns: Province, District, Ward */}
          <div className="grid grid-cols-3 gap-1.5">
            <div>
              <label className="text-[10px] text-gray-500 block mb-0.5">Tỉnh / TP</label>
              <input
                type="text"
                value={customer.province || "TP. Hồ Chí Minh"}
                onChange={(e) => updateCustomer(customer.id, { province: e.target.value })}
                className="w-full px-1.5 py-1 bg-white border border-gray-200 rounded text-[11px] outline-hidden truncate font-medium"
              />
            </div>
            <div>
              <label className="text-[10px] text-gray-500 block mb-0.5">Quận / Huyện</label>
              <input
                type="text"
                value={customer.district || "Quận 8"}
                onChange={(e) => updateCustomer(customer.id, { district: e.target.value })}
                className="w-full px-1.5 py-1 bg-white border border-gray-200 rounded text-[11px] outline-hidden truncate font-medium"
              />
            </div>
            <div>
              <label className="text-[10px] text-gray-500 block mb-0.5">Phường / Xã</label>
              <input
                type="text"
                value={customer.ward || "Phường 4"}
                onChange={(e) => updateCustomer(customer.id, { ward: e.target.value })}
                className="w-full px-1.5 py-1 bg-white border border-gray-200 rounded text-[11px] outline-hidden truncate font-medium"
              />
            </div>
          </div>

          {/* Address detail input */}
          <div>
            <label className="text-[10px] text-gray-500 block mb-0.5">Địa chỉ chi tiết (Số nhà, tên đường)</label>
            <input
              type="text"
              value={customer.detailAddress || ""}
              onChange={(e) => updateCustomer(customer.id, { detailAddress: e.target.value })}
              placeholder="VD: Nhà đỏ 15 đường 218 Cao Lỗ"
              className="w-full px-2 py-1 bg-white border border-gray-200 rounded text-xs outline-hidden font-medium text-gray-800"
            />
          </div>
        </div>

        {/* ================= KHỐI SẢN PHẨM ================= */}
        <div className="pt-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-extrabold text-gray-800 flex items-center space-x-1.5">
              <ShoppingBag className="w-3.5 h-3.5 text-blue-600" />
              <span>Sản phẩm ({draftOrder.items.length})</span>
            </span>

            {/* Quick Combo Button */}
            <button
              onClick={addComboItem}
              className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-300 font-bold text-[10px] hover:bg-emerald-100 flex items-center space-x-1 transition-colors"
            >
              <Sparkles className="w-3 h-3 text-emerald-600" />
              <span>+ Combo Tiết Kiệm</span>
            </button>
          </div>

          {/* Warehouse Selector */}
          <div className="flex items-center space-x-2 bg-gray-50 p-1.5 rounded-md border border-gray-200">
            <Building2 className="w-3.5 h-3.5 text-gray-500 shrink-0" />
            <span className="text-[10px] font-semibold text-gray-500 shrink-0">Kho xuất:</span>
            <select
              value={draftOrder.warehouseId}
              onChange={(e) => setDraftField("warehouseId", e.target.value)}
              className="w-full bg-white border border-gray-200 rounded px-1.5 py-0.5 text-[11px] font-semibold text-gray-800 outline-hidden"
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} {w.isDefault ? "(Mặc định)" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Product Search & Quick Add */}
          <div className="space-y-1">
            <input
              type="text"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="Tìm sản phẩm (Bột hành, Bột tỏi, SKU...)"
              className="w-full px-2 py-1 text-xs border border-gray-200 rounded outline-hidden bg-white"
            />

            {/* Quick product chips for 1-click add */}
            <div className="flex items-center space-x-1 overflow-x-auto py-1 scrollbar-none">
              {filteredProducts.map((p) => (
                <button
                  key={p.id}
                  onClick={() => addOrderItem(p, 1)}
                  className="px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 whitespace-nowrap text-[10px] font-semibold flex items-center space-x-1 shrink-0"
                >
                  <Plus className="w-2.5 h-2.5 text-blue-600" />
                  <span>{p.sku} ({p.basePrice / 1000}k)</span>
                </button>
              ))}
            </div>
          </div>

          {/* Selected Items Table */}
          {draftOrder.items.length === 0 ? (
            <div className="p-3 text-center text-gray-400 bg-gray-50 rounded border border-dashed border-gray-200 text-[11px]">
              Chưa có sản phẩm nào được chọn
            </div>
          ) : (
            <div className="border border-gray-200 rounded-md overflow-hidden divide-y divide-gray-100">
              {draftOrder.items.map((item, idx) => (
                <div key={item.id} className="p-2 flex items-center justify-between bg-white text-[11px]">
                  <div className="flex-1 pr-2">
                    <p className="font-bold text-gray-800 leading-tight truncate">{item.productName}</p>
                    <span className="text-[10px] text-gray-400 font-medium">
                      SKU: {item.sku} • {item.unitPrice.toLocaleString("vi-VN")}₫
                    </span>
                  </div>

                  {/* Quantity Stepper */}
                  <div className="flex items-center space-x-1.5 shrink-0">
                    <div className="flex items-center border border-gray-200 rounded">
                      <button
                        onClick={() => updateOrderItemQty(idx, item.quantity - 1)}
                        className="px-1.5 py-0.5 hover:bg-gray-100 text-gray-600 font-bold"
                      >
                        <Minus className="w-2.5 h-2.5" />
                      </button>
                      <span className="px-2 py-0.5 text-xs font-bold text-gray-800">{item.quantity}</span>
                      <button
                        onClick={() => updateOrderItemQty(idx, item.quantity + 1)}
                        className="px-1.5 py-0.5 hover:bg-gray-100 text-gray-600 font-bold"
                      >
                        <Plus className="w-2.5 h-2.5" />
                      </button>
                    </div>

                    <span className="font-bold text-gray-900 w-16 text-right">
                      {item.totalPrice.toLocaleString("vi-VN")}₫
                    </span>

                    <button
                      onClick={() => removeOrderItem(idx)}
                      className="text-gray-400 hover:text-red-500 p-1"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ================= KHỐI THANH TOÁN ================= */}
        <div className="pt-3 space-y-2">
          <span className="font-extrabold text-gray-800 flex items-center space-x-1.5">
            <BadgePercent className="w-3.5 h-3.5 text-blue-600" />
            <span>Thanh toán & Chiết khấu</span>
          </span>

          {/* Options: Freeship, Bank Transfer */}
          <div className="flex items-center space-x-4 bg-gray-50 p-2 rounded border border-gray-200 text-[11px]">
            <label className="flex items-center space-x-1.5 cursor-pointer font-semibold text-gray-700">
              <input
                type="checkbox"
                checked={draftOrder.isFreeShipping}
                onChange={(e) => setDraftField("isFreeShipping", e.target.checked)}
                className="rounded text-blue-600 w-3.5 h-3.5"
              />
              <span>Miễn phí giao hàng</span>
            </label>

            <label className="flex items-center space-x-1.5 cursor-pointer font-semibold text-gray-700">
              <input
                type="checkbox"
                checked={draftOrder.isPaid}
                onChange={(e) => {
                  setDraftField("isPaid", e.target.checked);
                  if (e.target.checked) setDraftField("paymentMethod", "BANK_TRANSFER");
                  else setDraftField("paymentMethod", "COD");
                }}
                className="rounded text-blue-600 w-3.5 h-3.5"
              />
              <span>Chuyển khoản trước</span>
            </label>
          </div>

          {/* Financial Breakdown */}
          <div className="space-y-1.5 pt-1 text-[11px]">
            <div className="flex justify-between text-gray-600">
              <span>Tổng tiền hàng:</span>
              <span className="font-semibold">{subtotal.toLocaleString("vi-VN")}₫</span>
            </div>

            <div className="flex justify-between text-gray-600">
              <span>Phí vận chuyển:</span>
              <span className="font-semibold">
                {draftOrder.isFreeShipping ? (
                  <span className="text-emerald-600 font-bold">0₫ (Freeship)</span>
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
                  className="w-20 px-1.5 py-0.5 border border-gray-200 rounded text-right text-[11px] font-semibold"
                />
                <span>₫</span>
              </div>
            </div>

            {/* Total COD / Amount in Large Highlight */}
            <div className="flex justify-between items-center pt-2 border-t border-gray-200 text-sm">
              <span className="font-extrabold text-gray-900">
                {draftOrder.isPaid ? "Tổng thanh toán:" : "Tổng tiền thu hộ (COD):"}
              </span>
              <span className="text-base font-black text-rose-600">
                {codAmount.toLocaleString("vi-VN")}₫
              </span>
            </div>
          </div>
        </div>

        {/* ================= KHỐI THÔNG TIN KHÁC & ĐVVC ================= */}
        <div className="pt-3 space-y-2.5">
          <span className="font-extrabold text-gray-800 flex items-center space-x-1.5">
            <Truck className="w-3.5 h-3.5 text-blue-600" />
            <span>Đơn vị vận chuyển & Ghi chú</span>
          </span>

          {/* Carrier Selector */}
          <div className="grid grid-cols-2 gap-1.5">
            {carrierList.map((c) => {
              const isSelected = draftOrder.carrierProvider === c.id;
              return (
                <button
                  key={c.id}
                  onClick={() => setDraftField("carrierProvider", c.id)}
                  className={`p-1.5 rounded border text-left flex items-center justify-between transition-all ${
                    isSelected
                      ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600"
                      : "border-gray-200 hover:bg-gray-50"
                  }`}
                >
                  <span className="font-bold text-[11px] text-gray-800">{c.logo}</span>
                  <span className="text-[10px] text-gray-500 font-semibold">{c.fee}</span>
                </button>
              );
            })}
          </div>

          {/* Assigned Sale & Notes */}
          <div className="space-y-1.5">
            <div>
              <label className="text-[10px] font-semibold text-gray-500 block mb-0.5">Phân công Sale</label>
              <select
                value={draftOrder.assignedSale}
                onChange={(e) => setDraftField("assignedSale", e.target.value)}
                className="w-full px-2 py-1 bg-white border border-gray-200 rounded text-xs outline-hidden font-medium"
              >
                <option value="Nguyễn Hoàng">Nguyễn Hoàng (Sale 1)</option>
                <option value="Lê Mai">Lê Mai (Sale 2)</option>
                <option value="Trần Thảo">Trần Thảo (Sale 3)</option>
              </select>
            </div>

            <div>
              <label className="text-[10px] font-semibold text-gray-500 block mb-0.5">Ghi chú in trên phiếu gửi (Bưu tá/Khách đọc)</label>
              <input
                type="text"
                value={draftOrder.printNote}
                onChange={(e) => setDraftField("printNote", e.target.value)}
                className="w-full px-2 py-1 bg-white border border-gray-200 rounded text-xs outline-hidden"
              />
            </div>

            <div>
              <label className="text-[10px] font-semibold text-gray-500 block mb-0.5">Ghi chú nội bộ</label>
              <input
                type="text"
                value={draftOrder.internalNote}
                onChange={(e) => setDraftField("internalNote", e.target.value)}
                className="w-full px-2 py-1 bg-white border border-gray-200 rounded text-xs outline-hidden"
              />
            </div>
          </div>
        </div>
      </div>

      {/* 3. Sticky Bottom: Create Order Button */}
      <div className="p-3 bg-white border-t border-gray-200 shrink-0 space-y-1.5 shadow-lg">
        <button
          onClick={handleCreateOrder}
          className="w-full py-2.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-extrabold text-sm shadow-sm flex items-center justify-center space-x-2 transition-all cursor-pointer"
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>TẠO ĐƠN & ĐẨY SANG {draftOrder.carrierProvider}</span>
        </button>

        <p className="text-[10px] text-center text-gray-400 font-medium">
          Mã vận đơn sẽ tự động tạo & đồng bộ với hội thoại
        </p>
      </div>
    </div>
  );
}
