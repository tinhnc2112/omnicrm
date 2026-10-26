"use client";

import React, { useState, useMemo } from "react";
import { Search, Plus, Trash2, X } from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { CarrierProvider, OrderStatus } from "@/types";

export function OrdersPage() {
  const {
    orders,
    products,
    warehouses,
    updateOrderStatus,
    bulkUpdateOrdersStatus,
    deleteOrder,
    fetchOrders,
  } = useCrmStore();

  const [activeTab, setActiveTab] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Form State for Quick Order Creation
  const [orderForm, setOrderForm] = useState({
    customerName: "",
    customerPhone: "",
    customerAddress: "",
    productId: "",
    quantity: 1,
    shippingFee: 0,
    discount: 0,
    carrierProvider: "GHN" as CarrierProvider,
    warehouseId: "",
  });

  const statusTabs: { key: string; label: string; status?: OrderStatus }[] = [
    { key: "ALL", label: "Tất cả" },
    { key: "NEW", label: "Mới" },
    { key: "CONFIRMED", label: "Đã xác nhận" },
    { key: "PACKING", label: "Đóng hàng" },
    { key: "SHIPPED", label: "Đang giao" },
    { key: "DELIVERED", label: "Đã nhận" },
    { key: "RETURNED", label: "Đơn hoàn" },
    { key: "CANCELLED", label: "Đã hủy" },
  ];

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      if (activeTab !== "ALL" && order.status !== activeTab) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const code = (order.code || (order as any).orderCode || "").toLowerCase();
        const name = (order.customerName || "").toLowerCase();
        const phone = order.customerPhone || "";
        return code.includes(q) || name.includes(q) || phone.includes(q);
      }
      return true;
    });
  }, [orders, activeTab, searchQuery]);

  const toggleSelectOrder = (id: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderForm.customerName.trim()) return;

    const selectedProduct = products.find((p) => p.id === orderForm.productId) || products[0];
    const items = selectedProduct
      ? [
          {
            id: `item_${Date.now()}`,
            productId: selectedProduct.id,
            productName: selectedProduct.name,
            sku: selectedProduct.sku,
            quantity: Number(orderForm.quantity) || 1,
            unitPrice: selectedProduct.basePrice,
            totalPrice: (Number(orderForm.quantity) || 1) * selectedProduct.basePrice,
          },
        ]
      : [];

    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: orderForm.customerName,
          customerPhone: orderForm.customerPhone,
          customerAddress: orderForm.customerAddress,
          items,
          shippingFee: orderForm.shippingFee,
          discount: orderForm.discount,
          carrierProvider: orderForm.carrierProvider,
          warehouseId: orderForm.warehouseId || warehouses[0]?.id || "",
        }),
      });
      const json = await res.json();
      if (json.success) {
        await fetchOrders();
        setIsModalOpen(false);
        setOrderForm({
          customerName: "",
          customerPhone: "",
          customerAddress: "",
          productId: "",
          quantity: 1,
          shippingFee: 0,
          discount: 0,
          carrierProvider: "GHN",
          warehouseId: "",
        });
      }
    } catch (e) {
      console.error("Lỗi tạo đơn:", e);
    }
  };

  const getStatusText = (status: OrderStatus) => {
    switch (status) {
      case "NEW":
        return "Mới";
      case "PENDING_STOCK":
        return "Chờ hàng";
      case "CONFIRMED":
        return "Đã xác nhận";
      case "PACKING":
        return "Đóng hàng";
      case "SHIPPED":
        return "Đang giao";
      case "DELIVERED":
        return "Đã nhận";
      case "RETURNED":
        return "Đơn hoàn";
      case "CANCELLED":
        return "Đã hủy";
      default:
        return status;
    }
  };

  return (
    <div className="min-h-[calc(100vh-48px)] bg-zinc-50 p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-base font-semibold text-zinc-900 tracking-tight">
            Quản lý Đơn hàng
          </h1>
          <p className="text-xs text-zinc-500">
            Theo dõi trạng thái giao hàng, thông tin khách và giá trị COD
          </p>
        </div>

        <button
          onClick={() => setIsModalOpen(true)}
          className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded text-xs font-medium flex items-center space-x-1 cursor-pointer transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>+ Tạo đơn hàng</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center space-x-1 border-b border-zinc-200 text-xs overflow-x-auto">
        {statusTabs.map((tab) => {
          const isActive = activeTab === tab.key;
          const count =
            tab.key === "ALL"
              ? orders.length
              : orders.filter((o) => o.status === tab.key).length;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`py-2 px-3 border-b-2 font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? "border-zinc-900 text-zinc-900"
                  : "border-transparent text-zinc-500 hover:text-zinc-800"
              }`}
            >
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Search & Bulk Actions */}
      <div className="bg-white rounded-lg border border-zinc-200 overflow-hidden">
        <div className="p-3 border-b border-zinc-200 flex items-center justify-between gap-3">
          <div className="relative max-w-xs w-full">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo mã đơn, tên, SĐT..."
              className="w-full pl-8 pr-3 py-1 text-xs bg-zinc-50 border border-zinc-200 rounded text-zinc-800 outline-hidden focus:bg-white"
            />
          </div>

          {selectedOrderIds.length > 0 && (
            <div className="flex items-center space-x-2 text-xs">
              <span className="text-zinc-500">Đã chọn {selectedOrderIds.length} đơn:</span>
              <button
                onClick={() => {
                  bulkUpdateOrdersStatus(selectedOrderIds, "CONFIRMED");
                  setSelectedOrderIds([]);
                }}
                className="px-2 py-1 border border-zinc-200 rounded hover:bg-zinc-50 text-zinc-700 cursor-pointer"
              >
                Xác nhận
              </button>
              <button
                onClick={() => {
                  bulkUpdateOrdersStatus(selectedOrderIds, "PACKING");
                  setSelectedOrderIds([]);
                }}
                className="px-2 py-1 border border-zinc-200 rounded hover:bg-zinc-50 text-zinc-700 cursor-pointer"
              >
                Đóng hàng
              </button>
              <button
                onClick={() => {
                  bulkUpdateOrdersStatus(selectedOrderIds, "SHIPPED");
                  setSelectedOrderIds([]);
                }}
                className="px-2 py-1 border border-zinc-200 rounded hover:bg-zinc-50 text-zinc-700 cursor-pointer"
              >
                Đang giao
              </button>
              <button
                onClick={() => {
                  bulkUpdateOrdersStatus(selectedOrderIds, "CANCELLED");
                  setSelectedOrderIds([]);
                }}
                className="px-2 py-1 border border-zinc-200 rounded hover:bg-zinc-50 text-zinc-700 cursor-pointer"
              >
                Hủy đơn
              </button>
            </div>
          )}
        </div>

        {/* Orders Table */}
        {filteredOrders.length === 0 ? (
          <div className="p-12 text-center text-xs text-zinc-400 space-y-2">
            <p className="font-medium text-zinc-700">Chưa có đơn hàng nào</p>
            <p className="text-[11px] text-zinc-400">
              Tạo đơn hàng trực tiếp hoặc chốt đơn từ màn hình chat POS.
            </p>
            <button
              onClick={() => setIsModalOpen(true)}
              className="mt-2 px-3 py-1.5 bg-zinc-900 text-white rounded text-xs font-medium cursor-pointer"
            >
              + Tạo đơn hàng đầu tiên
            </button>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50/70 border-b border-zinc-200 text-zinc-500 font-medium">
              <tr>
                <th className="py-2.5 px-4 w-10">
                  <input
                    type="checkbox"
                    checked={
                      selectedOrderIds.length > 0 &&
                      selectedOrderIds.length === filteredOrders.length
                    }
                    onChange={(e) =>
                      setSelectedOrderIds(e.target.checked ? filteredOrders.map((o) => o.id) : [])
                    }
                    className="rounded border-zinc-300 cursor-pointer"
                  />
                </th>
                <th className="py-2.5 px-4">Mã đơn</th>
                <th className="py-2.5 px-4">Khách hàng</th>
                <th className="py-2.5 px-4">Số điện thoại</th>
                <th className="py-2.5 px-4">Sản phẩm</th>
                <th className="py-2.5 px-4">Thu hộ (COD)</th>
                <th className="py-2.5 px-4">ĐVVC</th>
                <th className="py-2.5 px-4">Trạng thái</th>
                <th className="py-2.5 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filteredOrders.map((o) => {
                const code = o.code || (o as any).orderCode || `#DH-${o.id.slice(-4)}`;
                const isChecked = selectedOrderIds.includes(o.id);
                const itemsCount = o.items?.length || 0;
                const cod = o.codAmount ?? o.totalAmount ?? 0;

                return (
                  <tr key={o.id} className="hover:bg-zinc-50/50">
                    <td className="py-2.5 px-4">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectOrder(o.id)}
                        className="rounded border-zinc-300 cursor-pointer"
                      />
                    </td>
                    <td className="py-2.5 px-4 font-mono font-medium text-zinc-900">{code}</td>
                    <td className="py-2.5 px-4 font-medium text-zinc-900">{o.customerName}</td>
                    <td className="py-2.5 px-4 text-zinc-600">{o.customerPhone || "-"}</td>
                    <td className="py-2.5 px-4 text-zinc-600">
                      {itemsCount > 0 ? `${itemsCount} món` : "Chưa chọn"}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-zinc-900">
                      {cod.toLocaleString("vi-VN")}₫
                    </td>
                    <td className="py-2.5 px-4 text-zinc-600">{o.carrierProvider || "GHN"}</td>
                    <td className="py-2.5 px-4">
                      <select
                        value={o.status}
                        onChange={(e) => updateOrderStatus(o.id, e.target.value as OrderStatus)}
                        className="text-[11px] p-1 rounded border border-zinc-200 bg-white font-medium text-zinc-700 outline-hidden cursor-pointer"
                      >
                        {statusTabs
                          .filter((t) => t.key !== "ALL")
                          .map((t) => (
                            <option key={t.key} value={t.key}>
                              {t.label}
                            </option>
                          ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        onClick={() => {
                          if (confirm(`Bạn có chắc muốn xóa đơn ${code}?`)) {
                            deleteOrder(o.id);
                          }
                        }}
                        className="p-1 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                        title="Xóa đơn hàng"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Modal: Tạo đơn hàng mới */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg border border-zinc-200 max-w-lg w-full p-5 space-y-4 shadow-lg">
            <div className="flex items-center justify-between border-b border-zinc-200 pb-2.5">
              <h3 className="text-xs font-semibold text-zinc-900">Tạo đơn hàng mới</h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateOrder} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-zinc-600 block mb-1">Tên khách hàng *</label>
                  <input
                    type="text"
                    required
                    value={orderForm.customerName}
                    onChange={(e) => setOrderForm({ ...orderForm, customerName: e.target.value })}
                    placeholder="Nguyễn Văn A..."
                    className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-zinc-600 block mb-1">Số điện thoại *</label>
                  <input
                    type="text"
                    required
                    value={orderForm.customerPhone}
                    onChange={(e) => setOrderForm({ ...orderForm, customerPhone: e.target.value })}
                    placeholder="09..."
                    className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="text-zinc-600 block mb-1">Địa chỉ nhận hàng</label>
                <input
                  type="text"
                  value={orderForm.customerAddress}
                  onChange={(e) => setOrderForm({ ...orderForm, customerAddress: e.target.value })}
                  placeholder="Số nhà, đường, phường xã, quận huyện, tỉnh..."
                  className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-zinc-600 block mb-1">Chọn sản phẩm</label>
                  <select
                    value={orderForm.productId}
                    onChange={(e) => setOrderForm({ ...orderForm, productId: e.target.value })}
                    className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                  >
                    <option value="">(Chọn sản phẩm)</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} - {p.basePrice.toLocaleString("vi-VN")}₫
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-zinc-600 block mb-1">Số lượng</label>
                  <input
                    type="number"
                    min={1}
                    value={orderForm.quantity}
                    onChange={(e) =>
                      setOrderForm({ ...orderForm, quantity: Number(e.target.value) || 1 })
                    }
                    className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-zinc-600 block mb-1">Đơn vị vận chuyển</label>
                  <select
                    value={orderForm.carrierProvider}
                    onChange={(e) =>
                      setOrderForm({
                        ...orderForm,
                        carrierProvider: e.target.value as CarrierProvider,
                      })
                    }
                    className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                  >
                    <option value="GHN">Giao Hàng Nhanh (GHN)</option>
                    <option value="GHTK">Giao Hàng Tiết Kiệm (GHTK)</option>
                    <option value="VIETTEL_POST">Viettel Post</option>
                    <option value="SPX">Shopee Xpress (SPX)</option>
                    <option value="JT_EXPRESS">J&T Express</option>
                  </select>
                </div>
                <div>
                  <label className="text-zinc-600 block mb-1">Phí giao hàng (₫)</label>
                  <input
                    type="number"
                    value={orderForm.shippingFee}
                    onChange={(e) =>
                      setOrderForm({ ...orderForm, shippingFee: Number(e.target.value) || 0 })
                    }
                    className="w-full p-2 border border-zinc-200 rounded text-xs bg-zinc-50 focus:bg-white outline-hidden"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-zinc-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 border border-zinc-200 rounded text-xs text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded text-xs font-medium cursor-pointer"
                >
                  Lưu đơn hàng
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default OrdersPage;
