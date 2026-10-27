"use client";

import React, { useState, useMemo } from "react";
import { Search, Plus, Trash2, X, Calendar, Download, FileSpreadsheet } from "lucide-react";
import * as XLSX from "xlsx";
import { useCrmStore } from "@/stores/useCrmStore";
import { CarrierProvider, OrderStatus } from "@/types";

type TimeRangeFilter =
  | "ALL"
  | "TODAY"
  | "YESTERDAY"
  | "LAST_7_DAYS"
  | "LAST_30_DAYS"
  | "THIS_MONTH"
  | "CUSTOM";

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

  // Tra cứu theo thời gian
  const [timeRange, setTimeRange] = useState<TimeRangeFilter>("ALL");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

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

  const timeFilterPresets: { key: TimeRangeFilter; label: string }[] = [
    { key: "ALL", label: "Toàn thời gian" },
    { key: "TODAY", label: "Hôm nay" },
    { key: "YESTERDAY", label: "Hôm qua" },
    { key: "LAST_7_DAYS", label: "7 ngày qua" },
    { key: "LAST_30_DAYS", label: "30 ngày qua" },
    { key: "THIS_MONTH", label: "Tháng này" },
    { key: "CUSTOM", label: "Tùy chọn ngày..." },
  ];

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      // 1. Lọc theo trạng thái đơn
      if (activeTab !== "ALL" && order.status !== activeTab) return false;

      // 2. Lọc theo từ khóa tìm kiếm
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const code = (order.code || (order as any).orderCode || "").toLowerCase();
        const name = (order.customerName || "").toLowerCase();
        const phone = order.customerPhone || "";
        const channel = (order.channelName || "").toLowerCase();
        const address = (order.customerAddress || "").toLowerCase();
        if (
          !code.includes(q) &&
          !name.includes(q) &&
          !phone.includes(q) &&
          !channel.includes(q) &&
          !address.includes(q)
        ) {
          return false;
        }
      }

      // 3. Tra cứu theo thời gian tạo đơn
      if (timeRange !== "ALL") {
        const orderTime = new Date(order.createdAt).getTime();
        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const todayEnd = todayStart + 24 * 60 * 60 * 1000 - 1;

        if (timeRange === "TODAY") {
          if (orderTime < todayStart || orderTime > todayEnd) return false;
        } else if (timeRange === "YESTERDAY") {
          const yesterdayStart = todayStart - 24 * 60 * 60 * 1000;
          const yesterdayEnd = todayStart - 1;
          if (orderTime < yesterdayStart || orderTime > yesterdayEnd) return false;
        } else if (timeRange === "LAST_7_DAYS") {
          const sevenDaysAgo = todayStart - 7 * 24 * 60 * 60 * 1000;
          if (orderTime < sevenDaysAgo) return false;
        } else if (timeRange === "LAST_30_DAYS") {
          const thirtyDaysAgo = todayStart - 30 * 24 * 60 * 60 * 1000;
          if (orderTime < thirtyDaysAgo) return false;
        } else if (timeRange === "THIS_MONTH") {
          const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
          if (orderTime < monthStart) return false;
        } else if (timeRange === "CUSTOM") {
          if (startDate) {
            const startLimit = new Date(startDate).setHours(0, 0, 0, 0);
            if (orderTime < startLimit) return false;
          }
          if (endDate) {
            const endLimit = new Date(endDate).setHours(23, 59, 59, 999);
            if (orderTime > endLimit) return false;
          }
        }
      }

      return true;
    });
  }, [orders, activeTab, searchQuery, timeRange, startDate, endDate]);

  // Thống kê nhanh theo bộ lọc
  const summary = useMemo(() => {
    const totalAmount = filteredOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const totalCod = filteredOrders.reduce((sum, o) => sum + (o.codAmount || 0), 0);
    const totalShip = filteredOrders.reduce((sum, o) => sum + (o.shippingFee || 0), 0);
    return { totalAmount, totalCod, totalShip, count: filteredOrders.length };
  }, [filteredOrders]);

  const toggleSelectOrder = (id: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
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

  // Xuất file Excel tất cả thông tin đơn hàng
  const handleExportExcel = () => {
    if (filteredOrders.length === 0) {
      alert("Không có đơn hàng nào trong khoảng thời gian hoặc bộ lọc hiện tại để xuất Excel!");
      return;
    }

    const exportRows = filteredOrders.map((o, index) => {
      const pageId = o.pageId || (o.channelId ? o.channelId.replace(/^fb_/, "") : "");
      const pageName = o.channelName || o.pageName || "Fanpage Facebook";

      const itemsDetail = (o.items || [])
        .map(
          (it: any) =>
            `${it.productName || it.name || "Sản phẩm"} (SKU: ${it.sku || "N/A"}) x${
              it.quantity || 1
            } [${(it.unitPrice || it.price || 0).toLocaleString("vi-VN")}₫]`
        )
        .join("; \n");

      const totalItemsCount = (o.items || []).reduce(
        (sum: number, it: any) => sum + (Number(it.quantity) || 1),
        0
      );

      return {
        "STT": index + 1,
        "Mã đơn hàng": o.code || (o as any).orderCode || o.id,
        "Mã Page (Page ID)": pageId,
        "Tên Fanpage": pageName,
        "Ngày tạo đơn": o.createdAt ? new Date(o.createdAt).toLocaleString("vi-VN") : "",
        "Trạng thái": getStatusText(o.status),
        "Tên khách hàng": o.customerName || "",
        "Số điện thoại": o.customerPhone || "",
        "Địa chỉ giao hàng": o.customerAddress || "",
        "Chi tiết hàng hóa": itemsDetail,
        "Tổng SL sản phẩm": totalItemsCount,
        "Tiền hàng (₫)": o.totalAmount || 0,
        "Phí giao hàng (₫)": o.shippingFee || 0,
        "Giảm giá (₫)": o.discount || 0,
        "Tổng thu hộ COD (₫)": o.codAmount || 0,
        "Hình thức thanh toán": o.paymentMethod || "COD",
        "Trạng thái thanh toán": o.isPaid ? "Đã thanh toán" : "Thu COD",
        "Đơn vị vận chuyển": o.carrierProvider || "",
        "Mã vận đơn": o.carrierTrackingCode || "",
        "Kho xuất hàng": o.warehouseName || "Kho Tổng",
        "Ghi chú giao/in": o.printNote || "",
        "Ghi chú nội bộ": o.internalNote || "",
        "Nhân viên phụ trách": o.assignedSale || "Sale Trực Tuyến",
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(exportRows);

    // Canh chỉnh độ rộng từng cột
    worksheet["!cols"] = [
      { wch: 6 },  // STT
      { wch: 14 }, // Mã đơn
      { wch: 18 }, // Mã Page (Page ID)
      { wch: 24 }, // Tên Fanpage
      { wch: 20 }, // Ngày tạo
      { wch: 14 }, // Trạng thái
      { wch: 22 }, // Tên khách
      { wch: 14 }, // SĐT
      { wch: 40 }, // Địa chỉ
      { wch: 45 }, // Hàng hóa
      { wch: 14 }, // Tổng SL
      { wch: 15 }, // Tiền hàng
      { wch: 15 }, // Phí ship
      { wch: 14 }, // Giảm giá
      { wch: 18 }, // Tổng COD
      { wch: 16 }, // HTTT
      { wch: 16 }, // TT Thanh toán
      { wch: 16 }, // ĐVVC
      { wch: 16 }, // Mã vận đơn
      { wch: 18 }, // Kho
      { wch: 25 }, // Ghi chú in
      { wch: 25 }, // Ghi chú nội bộ
      { wch: 18 }, // Nhân viên
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "DanhSachDonHang");

    const dateStr = new Date().toISOString().slice(0, 10);
    const fileName = `Danh_Sach_Don_Hang_${dateStr}.xlsx`;
    XLSX.writeFile(workbook, fileName);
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

  return (
    <div className="min-h-[calc(100vh-56px)] bg-zinc-50/60 p-6 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-zinc-950 to-zinc-600">
            Quản lý Đơn hàng
          </h1>
          <p className="text-sm text-zinc-500 mt-0.5">
            Theo dõi trạng thái giao hàng, thông tin khách, tra cứu theo thời gian và xuất file Excel
          </p>
        </div>

        <div className="flex items-center space-x-2.5">
          <button
            onClick={handleExportExcel}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white rounded-lg text-sm font-semibold flex items-center space-x-2 cursor-pointer shadow-2xs transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            title="Xuất toàn bộ thông tin đơn hàng ra file Excel"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Xuất Excel ({filteredOrders.length})</span>
          </button>

          <button
            onClick={() => setIsModalOpen(true)}
            className="px-3.5 py-2 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] text-white rounded-lg text-sm font-semibold flex items-center space-x-1.5 cursor-pointer shadow-2xs transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          >
            <Plus className="w-4 h-4" />
            <span>+ Tạo đơn hàng</span>
          </button>
        </div>
      </div>

      {/* KPI Metric Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="p-4 bg-white rounded-xl border border-zinc-200/80 shadow-2xs">
          <span className="text-xs text-zinc-500 font-medium">Tổng số đơn hàng</span>
          <div className="flex items-baseline space-x-2 mt-1">
            <span className="text-2xl font-bold text-zinc-950 tabular-nums">{summary.count}</span>
            <span className="text-xs text-zinc-400 font-medium">đơn</span>
          </div>
        </div>
        <div className="p-4 bg-white rounded-xl border border-zinc-200/80 shadow-2xs">
          <span className="text-xs text-zinc-500 font-medium">Doanh số tiền hàng</span>
          <div className="flex items-baseline space-x-1.5 mt-1">
            <span className="text-2xl font-bold text-zinc-950 tabular-nums">
              {summary.totalAmount.toLocaleString("vi-VN")}
            </span>
            <span className="text-xs text-zinc-500 font-medium">₫</span>
          </div>
        </div>
        <div className="p-4 bg-white rounded-xl border border-zinc-200/80 shadow-2xs">
          <span className="text-xs text-zinc-500 font-medium">Tổng tiền thu hộ (COD)</span>
          <div className="flex items-baseline space-x-1.5 mt-1">
            <span className="text-2xl font-bold text-emerald-600 tabular-nums">
              {summary.totalCod.toLocaleString("vi-VN")}
            </span>
            <span className="text-xs text-emerald-700 font-medium">₫</span>
          </div>
        </div>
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
              className={`py-2.5 px-3.5 border-b-2 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                isActive
                  ? "border-zinc-950 text-zinc-950"
                  : "border-transparent text-zinc-500 hover:text-zinc-800"
              }`}
            >
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Time Range Filter Bar */}
      <div className="bg-white p-3.5 rounded-xl border border-zinc-200/80 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center flex-wrap gap-1.5">
          <span className="text-zinc-500 font-medium mr-1.5 flex items-center space-x-1.5">
            <Calendar className="w-4 h-4 text-zinc-400" />
            <span>Khoảng thời gian:</span>
          </span>
          {timeFilterPresets.map((preset) => {
            const isSelected = timeRange === preset.key;
            return (
              <button
                key={preset.key}
                onClick={() => setTimeRange(preset.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer ${
                  isSelected
                    ? "bg-zinc-950 text-white shadow-2xs"
                    : "bg-zinc-100 hover:bg-zinc-200/70 text-zinc-700"
                }`}
              >
                {preset.label}
              </button>
            );
          })}

          {timeRange === "CUSTOM" && (
            <div className="flex items-center space-x-1.5 ml-2">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2.5 py-1 border border-zinc-200 rounded-lg text-xs text-zinc-800 bg-zinc-50 focus:bg-white outline-hidden"
              />
              <span className="text-zinc-400">→</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2.5 py-1 border border-zinc-200 rounded-lg text-xs text-zinc-800 bg-zinc-50 focus:bg-white outline-hidden"
              />
            </div>
          )}
        </div>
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
                <th className="py-2.5 px-4">Kênh / Mã Page</th>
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
                const pageId = o.pageId || (o.channelId ? o.channelId.replace(/^fb_/, "") : "");
                const pageName = o.channelName || o.pageName || "Fanpage Facebook";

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
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-zinc-900 text-xs">{pageName}</p>
                      <span className="text-[10px] text-zinc-400 font-mono">
                        {pageId ? `Page ID: ${pageId}` : "Facebook"}
                      </span>
                    </td>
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
