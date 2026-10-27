"use client";

import React, { useState } from "react";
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
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { CarrierProvider, Order, OrderItem } from "@/types";

interface CreateOrderDedicatedModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOrderCreated?: (order: Order) => void;
}

export function CreateOrderDedicatedModal({
  isOpen,
  onClose,
  onOrderCreated,
}: CreateOrderDedicatedModalProps) {
  const {
    products,
    warehouses,
    channels,
    submitCreateOrder,
    draftOrder,
    setDraftField,
    addOrderItem,
    updateOrderItemQty,
    updateOrderItemPrice,
    removeOrderItem,
    customers,
  } = useCrmStore();

  const [customerName, setCustomerName] = useState("Nguyễn Thị Ngọc Mai");
  const [customerPhone, setCustomerPhone] = useState("0984561238");
  const [province, setProvince] = useState("TP. Hồ Chí Minh");
  const [district, setDistrict] = useState("Quận 8");
  const [ward, setWard] = useState("Phường 4");
  const [detailAddress, setDetailAddress] = useState("Nhà đỏ 15 đường 218 Cao Lỗ");
  const [searchProduct, setSearchProduct] = useState("");
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);

  if (!isOpen) return null;

  const subtotal = draftOrder.items.reduce((acc, it) => acc + it.totalPrice, 0);
  const effectiveShipping = draftOrder.isFreeShipping ? 0 : draftOrder.shippingFee;
  const totalAmount = Math.max(0, subtotal + effectiveShipping - draftOrder.discount);
  const codAmount = draftOrder.isPaid ? 0 : totalAmount;

  const carrierList: { id: CarrierProvider; label: string; fee: string; eta: string }[] = [
    { id: "GHN", label: "Giao Hàng Nhanh", fee: "22.000₫", eta: "Giao ngày mai" },
    { id: "GHTK", label: "Giao Hàng Tiết Kiệm", fee: "24.000₫", eta: "1-2 ngày" },
    { id: "SPX", label: "Shopee Xpress", fee: "19.000₫", eta: "Giao ngày mai" },
    { id: "VIETTEL_POST", label: "Viettel Post", fee: "25.000₫", eta: "2 ngày" },
    { id: "JT_EXPRESS", label: "J&T Express", fee: "23.000₫", eta: "1-2 ngày" },
  ];

  const handleCreate = async () => {
    const res = await submitCreateOrder();
    if (res) {
      setCreatedOrder(res);
      if (onOrderCreated) onOrderCreated(res);
      setTimeout(() => {
        setCreatedOrder(null);
        onClose();
      }, 1500);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden w-full max-w-5xl flex flex-col max-h-[92vh]">
        {/* Top Header */}
        <div className="px-5 py-3.5 border-b border-gray-200 flex items-center justify-between bg-gray-50/70">
          <div className="flex items-center space-x-2.5">
            <span className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm">
              <ShoppingBag className="w-4 h-4" />
            </span>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-sm font-extrabold text-gray-900">
                  TẠO ĐƠN HÀNG MỚI (POSCAKE MODAL)
                </h2>
                <span className="text-[10px] bg-blue-50 text-blue-700 font-bold px-2 py-0.5 rounded border border-blue-200">
                  #POS-ORDER
                </span>
              </div>
              <p className="text-[11px] text-gray-500">
                Lên đơn, chọn kho xuất hàng, tính phí vận chuyển và đẩy đơn trực tiếp
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Success Alert */}
        {createdOrder && (
          <div className="bg-emerald-600 text-white px-4 py-2 text-xs font-bold flex items-center space-x-2 animate-in slide-in-from-top">
            <CheckCircle2 className="w-4 h-4 text-emerald-200" />
            <span>Tạo thành công đơn {createdOrder.code}! Đã đẩy sang {createdOrder.carrierProvider}.</span>
          </div>
        )}

        {/* Body 2 Columns: Left Customer & Warehouse | Right Products & Payment */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column (5 cols): Customer & Warehouse & Carrier */}
          <div className="lg:col-span-5 space-y-4">
            {/* Warehouse & Channel */}
            <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-200 space-y-2 text-xs">
              <span className="font-extrabold text-gray-800 flex items-center space-x-1.5">
                <Building2 className="w-4 h-4 text-blue-600" />
                <span>Kho xuất hàng & Kênh bán</span>
              </span>

              <div className="space-y-2">
                <div>
                  <label className="text-[10px] text-gray-500 font-semibold block mb-0.5">Kho hàng</label>
                  <select
                    value={draftOrder.warehouseId}
                    onChange={(e) => setDraftField("warehouseId", e.target.value)}
                    className="w-full bg-white border border-gray-200 rounded-lg p-2 text-xs font-bold outline-hidden"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} {w.isDefault ? "(Mặc định)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] text-gray-500 font-semibold block mb-0.5">Nhân viên chốt đơn (Sale)</label>
                  <select
                    value={draftOrder.assignedSale}
                    onChange={(e) => setDraftField("assignedSale", e.target.value)}
                    className="w-full bg-white border border-gray-200 rounded-lg p-2 text-xs font-bold outline-hidden"
                  >
                    <option value="Nguyễn Hoàng">Nguyễn Hoàng (Sale 1)</option>
                    <option value="Lê Mai">Lê Mai (Sale 2)</option>
                    <option value="Trần Thảo">Trần Thảo (Sale 3)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Customer Details */}
            <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-200 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-gray-800 flex items-center space-x-1.5">
                  <User className="w-4 h-4 text-blue-600" />
                  <span>Thông tin người nhận</span>
                </span>
                <span className="text-[10px] font-bold text-blue-700 bg-blue-100 px-1.5 py-0.2 rounded">
                  Viettel (098...)
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-gray-500 font-semibold block mb-0.5">Số điện thoại</label>
                  <input
                    type="text"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full bg-amber-50 border border-amber-300 rounded-lg p-2 text-xs font-bold text-gray-900 outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-gray-500 font-semibold block mb-0.5">Tên khách hàng</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full bg-white border border-gray-200 rounded-lg p-2 text-xs font-semibold outline-hidden"
                  />
                </div>
              </div>

              {/* Location inputs */}
              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <label className="text-[10px] text-gray-500 block mb-0.5">Tỉnh / TP</label>
                  <input
                    type="text"
                    value={province}
                    onChange={(e) => setProvince(e.target.value)}
                    className="w-full bg-white border border-gray-200 rounded-lg p-1.5 text-xs outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-gray-500 block mb-0.5">Quận / Huyện</label>
                  <input
                    type="text"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    className="w-full bg-white border border-gray-200 rounded-lg p-1.5 text-xs outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-gray-500 block mb-0.5">Phường / Xã</label>
                  <input
                    type="text"
                    value={ward}
                    onChange={(e) => setWard(e.target.value)}
                    className="w-full bg-white border border-gray-200 rounded-lg p-1.5 text-xs outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] text-gray-500 block mb-0.5">Địa chỉ chi tiết</label>
                <input
                  type="text"
                  value={detailAddress}
                  onChange={(e) => setDetailAddress(e.target.value)}
                  className="w-full bg-white border border-gray-200 rounded-lg p-2 text-xs outline-hidden"
                />
              </div>

              <div>
                <label className="text-[10px] text-gray-500 block mb-0.5">Ghi chú in trên phiếu gửi</label>
                <input
                  type="text"
                  value={draftOrder.printNote}
                  onChange={(e) => setDraftField("printNote", e.target.value)}
                  className="w-full bg-white border border-gray-200 rounded-lg p-2 text-xs outline-hidden"
                />
              </div>
            </div>

            {/* Carrier Selector */}
            <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-200 space-y-2 text-xs">
              <span className="font-extrabold text-gray-800 flex items-center space-x-1.5">
                <Truck className="w-4 h-4 text-blue-600" />
                <span>Chọn Đơn vị vận chuyển</span>
              </span>

              <div className="space-y-1.5">
                {carrierList.map((c) => {
                  const isSelected = draftOrder.carrierProvider === c.id;
                  return (
                    <div
                      key={c.id}
                      onClick={() => setDraftField("carrierProvider", c.id)}
                      className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between transition-all ${
                        isSelected
                          ? "bg-blue-50 border-blue-600 ring-2 ring-blue-500/20"
                          : "bg-white border-gray-200 hover:bg-gray-100/70"
                      }`}
                    >
                      <div className="flex items-center space-x-2">
                        <input
                          type="radio"
                          name="dedicated_carrier"
                          checked={isSelected}
                          onChange={() => setDraftField("carrierProvider", c.id)}
                          className="text-blue-600"
                        />
                        <div>
                          <strong className="text-xs text-gray-900 block">{c.label}</strong>
                          <span className="text-[10px] text-gray-400">{c.eta}</span>
                        </div>
                      </div>
                      <span className="font-extrabold text-blue-700 text-xs">{c.fee}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column (7 cols): Products & Payment Calculation */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-4">
            {/* Products Selection Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-sm text-gray-900 flex items-center space-x-1.5">
                  <ShoppingBag className="w-4 h-4 text-blue-600" />
                  <span>Danh sách sản phẩm ({draftOrder.items.length})</span>
                </span>

                <button
                  onClick={() => {
                    const combo = products.find((p) => p.name.toLowerCase().includes("combo")) || products[0];
                    if (combo) addOrderItem(combo, 1);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-300 font-bold text-xs hover:bg-emerald-100 flex items-center space-x-1 transition-all"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                  <span>+ Combo Tiết Kiệm</span>
                </button>
              </div>

              {/* Quick Product Chips */}
              <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 scrollbar-none">
                {products.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => addOrderItem(p, 1)}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 text-xs font-bold hover:bg-blue-100 whitespace-nowrap flex items-center space-x-1 shrink-0"
                  >
                    <Plus className="w-3 h-3 text-blue-600" />
                    <span>{p.name} ({p.basePrice / 1000}k)</span>
                  </button>
                ))}
              </div>

              {/* Items Table */}
              <div className="border border-gray-200 rounded-xl overflow-hidden divide-y divide-gray-100 max-h-[260px] overflow-y-auto">
                {draftOrder.items.length === 0 ? (
                  <div className="p-8 text-center text-xs text-gray-400">
                    Chưa có sản phẩm nào. Nhấp vào các nút phía trên để thêm.
                  </div>
                ) : (
                  draftOrder.items.map((item, idx) => (
                    <div
                      key={item.id}
                      className="p-3 flex items-center justify-between bg-white text-xs hover:bg-gray-50/50"
                    >
                      <div className="flex-1 pr-3">
                        <h4 className="font-bold text-gray-900">{item.productName}</h4>
                        <div className="flex items-center space-x-2 mt-0.5">
                          <span className="text-[10px] text-gray-400">SKU: {item.sku}</span>
                          <span className="text-[10px] text-gray-300">•</span>
                          <div className="flex items-center space-x-1">
                            <span className="text-[10px] text-gray-500 font-medium">Giá:</span>
                            <input
                              type="number"
                              min="0"
                              step="1000"
                              value={item.unitPrice}
                              onChange={(e) => updateOrderItemPrice(idx, Number(e.target.value) || 0)}
                              className="w-20 px-1 py-0.5 border border-gray-300 rounded text-xs font-bold text-gray-900 bg-white text-right tabular-nums focus:outline-hidden focus:border-blue-500"
                              title="Chỉnh sửa đơn giá"
                            />
                            <span className="text-[10px] text-gray-500 font-semibold">₫</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center space-x-3 shrink-0">
                        <div className="flex items-center border border-gray-200 rounded-lg">
                          <button
                            onClick={() => updateOrderItemQty(idx, item.quantity - 1)}
                            className="p-1 hover:bg-gray-100 text-gray-600"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) => updateOrderItemQty(idx, Math.max(1, Number(e.target.value) || 1))}
                            className="w-10 text-center font-bold text-xs outline-hidden tabular-nums"
                          />
                          <button
                            onClick={() => updateOrderItemQty(idx, item.quantity + 1)}
                            className="p-1 hover:bg-gray-100 text-gray-600"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>

                        <span className="font-extrabold text-blue-700 w-24 text-right tabular-nums">
                          {item.totalPrice.toLocaleString("vi-VN")}₫
                        </span>

                        <button
                          onClick={() => removeOrderItem(idx)}
                          className="p-1 text-gray-400 hover:text-red-500 rounded"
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
            <div className="bg-gray-50 rounded-2xl p-4 border border-gray-200 space-y-3 text-xs">
              <div className="flex items-center space-x-4">
                <label className="flex items-center space-x-1.5 cursor-pointer font-bold text-gray-700">
                  <input
                    type="checkbox"
                    checked={draftOrder.isFreeShipping}
                    onChange={(e) => setDraftField("isFreeShipping", e.target.checked)}
                    className="w-4 h-4 text-blue-600 rounded"
                  />
                  <span>Miễn phí giao hàng (Freeship)</span>
                </label>

                <label className="flex items-center space-x-1.5 cursor-pointer font-bold text-gray-700">
                  <input
                    type="checkbox"
                    checked={draftOrder.isPaid}
                    onChange={(e) => {
                      setDraftField("isPaid", e.target.checked);
                      setDraftField("paymentMethod", e.target.checked ? "BANK_TRANSFER" : "COD");
                    }}
                    className="w-4 h-4 text-blue-600 rounded"
                  />
                  <span>Khách đã chuyển khoản trước</span>
                </label>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-gray-200">
                <div className="flex justify-between text-gray-600">
                  <span>Tiền hàng:</span>
                  <span className="font-bold">{subtotal.toLocaleString("vi-VN")}₫</span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>Phí ship báo khách:</span>
                  <span className="font-bold">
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
                      className="w-20 px-2 py-0.5 bg-white border border-gray-200 rounded text-right font-bold text-xs"
                    />
                    <span>₫</span>
                  </div>
                </div>

                <div className="flex justify-between items-center pt-2 border-t border-gray-200 text-sm">
                  <span className="font-extrabold text-gray-900">
                    {draftOrder.isPaid ? "Tổng tiền thanh toán:" : "Tổng tiền thu hộ (COD):"}
                  </span>
                  <span className="text-xl font-black text-rose-600">
                    {codAmount.toLocaleString("vi-VN")}₫
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-200 flex items-center justify-between">
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-white rounded-lg border border-gray-200"
          >
            Đóng
          </button>

          <div className="flex items-center space-x-2.5">
            <button
              onClick={() => alert("Đã lưu đơn nháp vào hệ thống")}
              className="px-4 py-2 text-xs font-bold text-gray-700 bg-white border border-gray-200 hover:bg-gray-100 rounded-xl shadow-2xs"
            >
              Lưu đơn nháp
            </button>

            <button
              onClick={handleCreate}
              className="px-6 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-xl shadow-md flex items-center space-x-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>TẠO ĐƠN & ĐẨY SANG {draftOrder.carrierProvider}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
