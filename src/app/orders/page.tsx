"use client";

import React, { useState, useMemo } from "react";
import {
  Package,
  Search,
  Filter,
  Printer,
  Truck,
  Download,
  CheckCircle2,
  Calendar,
  Eye,
  Plus,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { CarrierProvider, Order, OrderStatus } from "@/types";
import { CreateOrderDedicatedModal } from "@/components/modals/CreateOrderDedicatedModal";
import { DateRangePickerModal } from "@/components/modals/DateRangePickerModal";

export default function OrdersPage() {
  const {
    orders,
    updateOrderStatus,
    bulkUpdateOrdersStatus,
    bulkPushToCarrier,
  } = useCrmStore();

  const [activeTab, setActiveTab] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [bulkCarrier, setBulkCarrier] = useState<CarrierProvider>("GHN");
  const [actionSuccessMsg, setActionSuccessMsg] = useState<string | null>(null);
  const [isDedicatedPosOpen, setIsDedicatedPosOpen] = useState(false);
  const [isDateModalOpen, setIsDateModalOpen] = useState(false);
  const [dateRangeLabel, setDateRangeLabel] = useState("Tháng 10/2026");

  const statusTabs: { key: string; label: string; status?: OrderStatus }[] = [
    { key: "ALL", label: "Tất cả" },
    { key: "NEW", label: "Mới", status: "NEW" },
    { key: "PENDING_STOCK", label: "Chờ hàng", status: "PENDING_STOCK" },
    { key: "CONFIRMED", label: "Đã xác nhận", status: "CONFIRMED" },
    { key: "PACKING", label: "Đang đóng hàng", status: "PACKING" },
    { key: "SHIPPED", label: "Đã gửi hàng", status: "SHIPPED" },
    { key: "DELIVERED", label: "Đã nhận", status: "DELIVERED" },
    { key: "RETURNED", label: "Đơn hoàn", status: "RETURNED" },
    { key: "CANCELLED", label: "Đã hủy", status: "CANCELLED" },
  ];

  // Tab counts
  const tabCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: orders.length };
    orders.forEach((o) => {
      counts[o.status] = (counts[o.status] || 0) + 1;
    });
    return counts;
  }, [orders]);

  // Filtered orders
  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      if (activeTab !== "ALL" && order.status !== activeTab) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchCode = order.code.toLowerCase().includes(q);
        const matchCust = order.customerName.toLowerCase().includes(q);
        const matchPhone = order.customerPhone.includes(q);
        const matchTracking = order.carrierTrackingCode?.toLowerCase().includes(q);
        return matchCode || matchCust || matchPhone || matchTracking;
      }
      return true;
    });
  }, [orders, activeTab, searchQuery]);

  const toggleSelectAll = () => {
    if (selectedOrderIds.length === filteredOrders.length) {
      setSelectedOrderIds([]);
    } else {
      setSelectedOrderIds(filteredOrders.map((o) => o.id));
    }
  };

  const toggleSelectOrder = (id: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBulkPrint = () => {
    setActionSuccessMsg(`Đã tạo lệnh in phiếu gửi hàng loạt cho ${selectedOrderIds.length} đơn hàng!`);
    setTimeout(() => setActionSuccessMsg(null), 4000);
  };

  const handleBulkPush = () => {
    bulkPushToCarrier(selectedOrderIds, bulkCarrier);
    setActionSuccessMsg(
      `Đã đẩy thành công ${selectedOrderIds.length} đơn sang đơn vị vận chuyển ${bulkCarrier}!`
    );
    setSelectedOrderIds([]);
    setTimeout(() => setActionSuccessMsg(null), 4000);
  };

  const handleBulkUpdateStatus = (status: OrderStatus) => {
    bulkUpdateOrdersStatus(selectedOrderIds, status);
    setActionSuccessMsg(`Đã cập nhật trạng thái ${selectedOrderIds.length} đơn sang ${status}!`);
    setSelectedOrderIds([]);
    setTimeout(() => setActionSuccessMsg(null), 4000);
  };

  const getStatusBadge = (status: OrderStatus) => {
    switch (status) {
      case "NEW":
        return <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-blue-100 text-blue-800">Mới tạo</span>;
      case "PENDING_STOCK":
        return <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-amber-100 text-amber-800">Chờ hàng</span>;
      case "CONFIRMED":
        return <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-sky-100 text-sky-800">Đã xác nhận</span>;
      case "PACKING":
        return <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-indigo-100 text-indigo-800">Đang đóng hàng</span>;
      case "SHIPPED":
        return <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-purple-100 text-purple-800">Đang giao</span>;
      case "DELIVERED":
        return <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-emerald-100 text-emerald-800">Đã nhận hàng</span>;
      case "RETURNED":
        return <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-rose-100 text-rose-800">Đơn hoàn</span>;
      case "CANCELLED":
        return <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-gray-200 text-gray-700">Đã hủy</span>;
    }
  };

  return (
    <>
      <div className="min-h-[calc(100vh-56px)] bg-[#f8fafc] flex flex-col p-5 space-y-4">
        {/* Title & Actions Bar */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold text-gray-900 tracking-tight flex items-center space-x-2">
              <Package className="w-5 h-5 text-blue-600" />
              <span>Quản lý Đơn hàng (Poscake Data Grid)</span>
            </h1>
            <p className="text-xs text-gray-500">
              Theo dõi dòng đời đơn hàng từ Fanpage/Zalo, xuất kho và đẩy đơn ĐVVC
            </p>
          </div>

          <div className="flex items-center space-x-2">
            {/* Date-Picker Trigger */}
            <button
              onClick={() => setIsDateModalOpen(true)}
              className="px-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-bold text-gray-700 hover:border-blue-500 flex items-center space-x-1.5 shadow-2xs"
            >
              <Calendar className="w-3.5 h-3.5 text-blue-600" />
              <span>{dateRangeLabel}</span>
            </button>

            {/* Export Excel */}
            <button
              onClick={() => alert("Xuất file Excel danh sách đơn hàng")}
              className="px-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-semibold text-gray-700 hover:bg-gray-50 flex items-center space-x-1.5 shadow-2xs"
            >
              <Download className="w-3.5 h-3.5 text-gray-500" />
              <span>Xuất Excel</span>
            </button>

            {/* Dedicated POS Create Order Button */}
            <button
              onClick={() => setIsDedicatedPosOpen(true)}
              className="px-4 py-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-lg text-xs font-extrabold flex items-center space-x-1.5 shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>+ Tạo đơn hàng POS</span>
            </button>
          </div>
        </div>

        {/* Action Notification Alert */}
        {actionSuccessMsg && (
          <div className="p-3 bg-emerald-600 text-white rounded-lg text-xs font-bold flex items-center space-x-2 shadow-sm animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
            <span>{actionSuccessMsg}</span>
          </div>
        )}

        {/* Main Table Container */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-2xs overflow-hidden flex flex-col flex-1">
          {/* Status Tabs Bar */}
          <div className="flex items-center border-b border-gray-200 px-3 overflow-x-auto scrollbar-none bg-gray-50/50">
            {statusTabs.map((tab) => {
              const isCurrent = activeTab === tab.key;
              const count = tabCounts[tab.key] || 0;
              return (
                <button
                  key={tab.key}
                  onClick={() => setActiveTab(tab.key)}
                  className={`py-3 px-3.5 text-xs font-bold border-b-2 transition-all whitespace-nowrap flex items-center space-x-1.5 ${
                    isCurrent
                      ? "border-blue-600 text-blue-600 bg-white"
                      : "border-transparent text-gray-500 hover:text-gray-900"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                      isCurrent
                        ? "bg-blue-100 text-blue-800 font-extrabold"
                        : "bg-gray-200 text-gray-600 font-medium"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Filter & Search Bar */}
          <div className="p-3 border-b border-gray-200 flex flex-col md:flex-row md:items-center justify-between gap-2 bg-white">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo Mã đơn, Khách hàng, SĐT, Mã vận đơn..."
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-gray-200 rounded-md focus:ring-1 focus:ring-blue-500 outline-hidden"
              />
            </div>

            {/* Bulk Action Toolbar */}
            {selectedOrderIds.length > 0 && (
              <div className="flex items-center space-x-2 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg text-xs animate-in fade-in">
                <span className="font-bold text-blue-900">
                  Đã chọn {selectedOrderIds.length} đơn:
                </span>

                <button
                  onClick={handleBulkPrint}
                  className="px-2.5 py-1 bg-white border border-blue-300 hover:bg-blue-100 text-blue-800 rounded font-semibold flex items-center space-x-1 shadow-2xs"
                >
                  <Printer className="w-3.5 h-3.5 text-blue-600" />
                  <span>In phiếu gửi</span>
                </button>

                <div className="flex items-center space-x-1 bg-white border border-blue-300 rounded px-1.5 py-0.5">
                  <select
                    value={bulkCarrier}
                    onChange={(e) => setBulkCarrier(e.target.value as CarrierProvider)}
                    className="text-xs font-bold text-gray-800 bg-transparent outline-hidden pr-1"
                  >
                    <option value="GHN">GHN Express</option>
                    <option value="GHTK">GHTK</option>
                    <option value="SPX">Shopee Xpress</option>
                    <option value="VIETTEL_POST">Viettel Post</option>
                  </select>
                  <button
                    onClick={handleBulkPush}
                    className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white rounded font-bold"
                  >
                    Đẩy đơn
                  </button>
                </div>

                <select
                  onChange={(e) => {
                    if (e.target.value) handleBulkUpdateStatus(e.target.value as OrderStatus);
                  }}
                  defaultValue=""
                  className="bg-white border border-blue-300 rounded px-2 py-1 text-xs font-semibold text-gray-800 outline-hidden"
                >
                  <option value="" disabled>
                    Cập nhật trạng thái...
                  </option>
                  <option value="CONFIRMED">Đã xác nhận</option>
                  <option value="PACKING">Đang đóng hàng</option>
                  <option value="SHIPPED">Đã gửi hàng</option>
                  <option value="DELIVERED">Đã nhận hàng</option>
                  <option value="CANCELLED">Hủy đơn</option>
                </select>
              </div>
            )}
          </div>

          {/* Data Grid Table */}
          <div className="flex-1 overflow-x-auto">
            <table className="w-full text-left text-xs text-gray-700 border-collapse">
              <thead className="bg-gray-50 border-b border-gray-200 text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                <tr>
                  <th className="p-3 w-10">
                    <input
                      type="checkbox"
                      checked={
                        filteredOrders.length > 0 &&
                        selectedOrderIds.length === filteredOrders.length
                      }
                      onChange={toggleSelectAll}
                      className="rounded text-blue-600 w-3.5 h-3.5 cursor-pointer"
                    />
                  </th>
                  <th className="p-3">Mã đơn & Ngày tạo</th>
                  <th className="p-3">Khách hàng</th>
                  <th className="p-3">Kênh bán</th>
                  <th className="p-3">Sản phẩm</th>
                  <th className="p-3 text-right">Tổng COD</th>
                  <th className="p-3">Kho & ĐVVC</th>
                  <th className="p-3">Sale phụ trách</th>
                  <th className="p-3 text-center">Trạng thái</th>
                  <th className="p-3 text-center">Thao tác</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100">
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-gray-400">
                      Không tìm thấy đơn hàng nào trong mục này
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((ord) => {
                    const isChecked = selectedOrderIds.includes(ord.id);
                    return (
                      <tr
                        key={ord.id}
                        className={`hover:bg-blue-50/40 transition-colors ${
                          isChecked ? "bg-blue-50/70" : ""
                        }`}
                      >
                        <td className="p-3">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectOrder(ord.id)}
                            className="rounded text-blue-600 w-3.5 h-3.5 cursor-pointer"
                          />
                        </td>

                        <td className="p-3">
                          <span className="font-extrabold text-blue-600 text-xs block">
                            {ord.code}
                          </span>
                          <span className="text-[10px] text-gray-400">{ord.createdAt}</span>
                        </td>

                        <td className="p-3">
                          <span className="font-bold text-gray-900 block">{ord.customerName}</span>
                          <span className="text-[11px] text-amber-800 font-semibold block">
                            {ord.customerPhone}
                          </span>
                          <span className="text-[10px] text-gray-500 truncate block max-w-[180px]">
                            {ord.fullAddress}
                          </span>
                        </td>

                        <td className="p-3">
                          <span className="font-medium text-[11px] text-gray-800 block">
                            {ord.channelName}
                          </span>
                          <span className="text-[10px] text-gray-400">
                            {ord.paymentMethod === "COD" ? "Thu hộ COD" : "Chuyển khoản"}
                          </span>
                        </td>

                        <td className="p-3">
                          <div className="space-y-0.5 max-w-[200px]">
                            {ord.items.map((it, idx) => (
                              <div key={idx} className="text-[11px] flex justify-between">
                                <span className="truncate pr-1 text-gray-800">{it.productName}</span>
                                <span className="font-bold text-gray-900 shrink-0">x{it.quantity}</span>
                              </div>
                            ))}
                          </div>
                        </td>

                        <td className="p-3 text-right">
                          <span className="font-black text-rose-600 text-xs block">
                            {ord.codAmount.toLocaleString("vi-VN")}₫
                          </span>
                          {ord.isFreeShipping && (
                            <span className="text-[9px] font-bold text-emerald-600">Freeship</span>
                          )}
                        </td>

                        <td className="p-3">
                          <span className="font-semibold text-[11px] text-gray-800 block">
                            {ord.warehouseName}
                          </span>
                          {ord.carrierTrackingCode ? (
                            <span className="text-[10px] font-bold text-purple-700 bg-purple-50 px-1 py-0.2 rounded border border-purple-200 inline-block mt-0.5">
                              {ord.carrierProvider}: {ord.carrierTrackingCode}
                            </span>
                          ) : (
                            <span className="text-[10px] text-gray-400">
                              Chưa đẩy ĐVVC ({ord.carrierProvider || "GHN"})
                            </span>
                          )}
                        </td>

                        <td className="p-3">
                          <span className="font-medium text-[11px] text-gray-700">
                            {ord.assignedSale}
                          </span>
                        </td>

                        <td className="p-3 text-center">{getStatusBadge(ord.status)}</td>

                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center space-x-1">
                            <button
                              title="In phiếu gửi"
                              onClick={() => alert(`In phiếu gửi đơn ${ord.code}`)}
                              className="p-1 hover:text-blue-600 hover:bg-gray-100 rounded text-gray-500"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              title="Xem chi tiết"
                              onClick={() => alert(`Xem chi tiết đơn ${ord.code}`)}
                              className="p-1 hover:text-blue-600 hover:bg-gray-100 rounded text-gray-500"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Dedicated POS Order Modal */}
      <CreateOrderDedicatedModal
        isOpen={isDedicatedPosOpen}
        onClose={() => setIsDedicatedPosOpen(false)}
      />

      {/* Date Picker Modal */}
      <DateRangePickerModal
        isOpen={isDateModalOpen}
        onClose={() => setIsDateModalOpen(false)}
        onApply={(label) => setDateRangeLabel(label)}
        initialPreset={dateRangeLabel}
      />
    </>
  );
}
