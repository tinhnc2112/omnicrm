"use client";

import React, { useState, useMemo } from "react";
import {
  Search,
  Plus,
  Trash2,
  X,
  Calendar,
  Download,
  FileSpreadsheet,
  RefreshCw,
  LayoutGrid,
  ArrowUpDown,
  Filter,
  Bookmark,
  SlidersHorizontal,
  Truck,
  Printer,
  Tag,
  MoreHorizontal,
  Zap,
  ChevronDown,
  Check,
  Edit,
  User,
  Phone,
} from "lucide-react";
import * as XLSX from "xlsx";
import { useCrmStore } from "@/stores/useCrmStore";
import { CarrierProvider, Order, OrderStatus } from "@/types";
import { detectCarrier } from "@/lib/vietnameseAddressParser";
import { CustomerAvatar } from "@/components/conversations/CustomerAvatar";
import { OrderPancakeDetailModal } from "@/components/modals/OrderPancakeDetailModal";

type TimeRangeFilter =
  | "ALL"
  | "TODAY"
  | "YESTERDAY"
  | "LAST_7_DAYS"
  | "LAST_30_DAYS"
  | "THIS_MONTH"
  | "CUSTOM";

export default function OrdersPage() {
  const {
    orders,
    products,
    warehouses,
    updateOrderStatus,
    updateOrderInfo,
    updateCustomer,
    bulkUpdateOrdersStatus,
    bulkPushToCarrier,
    deleteOrder,
    fetchOrders,
  } = useCrmStore();

  const [topTab, setTopTab] = useState<"ORDERS" | "NEED_ACTION" | "LATE" | "LOCATION">("ORDERS");
  const [activeStatusTab, setActiveStatusTab] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isCarrierModalOpen, setIsCarrierModalOpen] = useState(false);
  const [selectedCarrier, setSelectedCarrier] = useState<CarrierProvider>("SPX");
  const [carrierNote, setCarrierNote] = useState("Đơn vị vận chuyển lấy hàng trong chiều nay");
  const [statusDropdownOpen, setStatusDropdownOpen] = useState<string | null>(null);

  // Modal chỉnh sửa toàn diện thông tin đơn hàng chuẩn Pancake
  const [selectedOrderToEdit, setSelectedOrderToEdit] = useState<Order | null>(null);

  // Modal chỉnh sửa thông tin khách hàng từ danh sách đơn hàng
  const [editingOrderCustomer, setEditingOrderCustomer] = useState<Order | null>(null);
  const [editCustName, setEditCustName] = useState("");
  const [editCustPhone, setEditCustPhone] = useState("");
  const [editCustAddress, setEditCustAddress] = useState("");
  const [editCustNote, setEditCustNote] = useState("");

  const openEditCustomerOrderModal = (o: Order) => {
    setEditingOrderCustomer(o);
    setEditCustName(o.customerName || "");
    setEditCustPhone(o.customerPhone || "");
    setEditCustAddress(o.customerAddress || (o as any).fullAddress || "");
    setEditCustNote(o.printNote || o.internalNote || "");
  };

  const handleSaveOrderCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrderCustomer) return;

    await updateOrderInfo(editingOrderCustomer.id, {
      customerName: editCustName.trim(),
      customerPhone: editCustPhone.trim(),
      customerAddress: editCustAddress.trim(),
      printNote: editCustNote.trim(),
    });

    if (editingOrderCustomer.customerId) {
      updateCustomer(editingOrderCustomer.customerId, {
        name: editCustName.trim(),
        phone: editCustPhone.trim(),
        fullAddress: editCustAddress.trim(),
        detailAddress: editCustAddress.trim(),
      });
    }

    setEditingOrderCustomer(null);
  };

  // Tra cứu theo thời gian
  const [timeRange, setTimeRange] = useState<TimeRangeFilter>("TODAY");
  const [isTimePickerOpen, setIsTimePickerOpen] = useState(false);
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
    warehouseId: "",
  });

  const statusTabs = [
    { key: "ALL", label: "Tất cả" },
    { key: "NEW", label: "Mới" },
    { key: "PENDING_STOCK", label: "Chờ hàng" },
    { key: "CONFIRMED", label: "Đã xác nhận" },
    { key: "PACKING", label: "Đang đóng hàng" },
    { key: "WAITING_SHIPPER", label: "Chờ chuyển hàng" },
    { key: "SHIPPED", label: "Đã gửi hàng" },
    { key: "DELIVERED", label: "Đã nhận" },
    { key: "PAID", label: "Đã thu tiền" },
    { key: "RETURNING", label: "Đang hoàn" },
    { key: "EXCHANGING", label: "Đang đổi" },
    { key: "PARTIAL_RETURN", label: "Hoàn 1 phần" },
    { key: "RETURNED", label: "Đã hoàn" },
  ];

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      // 1. Lọc theo trạng thái đơn
      if (activeStatusTab !== "ALL") {
        if (activeStatusTab === "NEW" && order.status !== "NEW") return false;
        if (activeStatusTab === "SHIPPED" && order.status !== "SHIPPED") return false;
        if (activeStatusTab === "CONFIRMED" && order.status !== "CONFIRMED") return false;
        if (activeStatusTab === "PACKING" && order.status !== "PACKING") return false;
        if (activeStatusTab === "DELIVERED" && order.status !== "DELIVERED") return false;
        if (activeStatusTab === "RETURNED" && order.status !== "RETURNED") return false;
        if (activeStatusTab === "PENDING_STOCK" && order.status !== "PENDING_STOCK") return false;
        if (
          !["NEW", "SHIPPED", "CONFIRMED", "PACKING", "DELIVERED", "RETURNED", "PENDING_STOCK"].includes(
            activeStatusTab
          ) &&
          order.status !== activeStatusTab
        ) {
          return false;
        }
      }

      // 2. Lọc theo từ khóa tìm kiếm
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const code = (order.code || (order as any).orderCode || "").toLowerCase();
        const name = (order.customerName || "").toLowerCase();
        const phone = order.customerPhone || "";
        const channel = (order.channelName || "").toLowerCase();
        const address = (order.customerAddress || order.fullAddress || "").toLowerCase();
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

      return true;
    });
  }, [orders, activeStatusTab, searchQuery]);

  // Đếm số lượng theo trạng thái
  const countsByStatus = useMemo(() => {
    const counts: Record<string, number> = { ALL: orders.length };
    statusTabs.forEach((t) => {
      if (t.key !== "ALL") counts[t.key] = 0;
    });

    orders.forEach((o) => {
      if (o.status === "NEW") counts["NEW"] = (counts["NEW"] || 0) + 1;
      else if (o.status === "SHIPPED") counts["SHIPPED"] = (counts["SHIPPED"] || 0) + 1;
      else if (o.status === "CONFIRMED") counts["CONFIRMED"] = (counts["CONFIRMED"] || 0) + 1;
      else if (o.status === "PACKING") counts["PACKING"] = (counts["PACKING"] || 0) + 1;
      else if (o.status === "DELIVERED") counts["DELIVERED"] = (counts["DELIVERED"] || 0) + 1;
      else if (o.status === "RETURNED") counts["RETURNED"] = (counts["RETURNED"] || 0) + 1;
      else if (counts[o.status] !== undefined) counts[o.status] += 1;
    });

    return counts;
  }, [orders]);

  const toggleSelectOrder = (id: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedOrderIds(filteredOrders.map((o) => o.id));
    } else {
      setSelectedOrderIds([]);
    }
  };

  // Helper render Badge Nhà mạng SIM
  const renderSimCarrierBadge = (phone: string) => {
    if (!phone) return null;
    const carrier = detectCarrier(phone);

    switch (carrier) {
      case "Viettel":
        return (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-[#ffccd3] bg-[#fff0f2] text-[#ee0033] select-none shrink-0">
            Viettel
          </span>
        );
      case "Vinaphone":
        return (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-[#cce5ff] bg-[#f0f7ff] text-[#0066cc] select-none shrink-0">
            Vinaphone
          </span>
        );
      case "Mobifone":
        return (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-[#c2ebd9] bg-[#f0faf5] text-[#009966] select-none shrink-0">
            Mobifone
          </span>
        );
      case "Vietnamobile":
        return (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-[#ffdbb8] bg-[#fff5eb] text-[#ff6600] select-none shrink-0">
            Vietnamobile
          </span>
        );
      default:
        return (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-zinc-200 bg-zinc-50 text-zinc-600 select-none shrink-0">
            Khác
          </span>
        );
    }
  };

  // Format thời gian cập nhật TT
  const formatUpdateTime = (dateStr?: string) => {
    if (!dateStr) return { time: "12:00", isToday: true };
    try {
      const d = new Date(dateStr);
      const time = new Intl.DateTimeFormat("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(d);
      return { time, isToday: true };
    } catch {
      return { time: "12:00", isToday: true };
    }
  };

  // Xử lý gửi đơn hàng sang ĐVVC
  const handleConfirmPushToCarrier = () => {
    if (selectedOrderIds.length === 0) return;

    fetch("/api/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderIds: selectedOrderIds,
        carrier: selectedCarrier,
        status: "SHIPPED",
        carrierNote,
      }),
    }).catch(console.error);

    // Cập nhật State trực tiếp
    bulkPushToCarrier(selectedOrderIds, selectedCarrier);

    setIsCarrierModalOpen(false);
    setSelectedOrderIds([]);
    alert(`Đã gửi thành công ${selectedOrderIds.length} đơn hàng sang ĐVVC (${selectedCarrier})!`);
  };

  // Xuất file Excel tất cả thông tin đơn hàng
  const handleExportExcel = () => {
    if (filteredOrders.length === 0) {
      alert("Không có đơn hàng nào trong bộ lọc hiện tại để xuất Excel!");
      return;
    }

    const exportRows = filteredOrders.map((o) => {
      const code = o.code || (o as any).orderCode || `#DH-${o.id.slice(-4)}`;
      return {
        "Mã đơn hàng": code,
        "Khách hàng": o.customerName,
        "Số điện thoại": o.customerPhone || "",
        "Nhà mạng": o.customerPhone ? detectCarrier(o.customerPhone) : "",
        "Địa chỉ giao hàng": o.customerAddress || o.fullAddress || "",
        "Sản phẩm": o.items?.map((it) => `${it.productName} x ${it.quantity}`).join(", ") || "Chưa có",
        "Tiền thu hộ (COD)": o.codAmount ?? o.totalAmount ?? 0,
        "ĐVVC": o.carrierProvider || "",
        "Mã vận đơn": o.carrierTrackingCode || "",
        "Trạng thái": o.status === "NEW" ? "Mới" : o.status === "SHIPPED" ? "Đã gửi hàng" : o.status,
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Danh_sach_don_hang");
    XLSX.writeFile(workbook, `FB_CRM_DonHang_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#f8fafc] text-zinc-900 select-none overflow-hidden">
      {/* 1. Header Toolbar chính */}
      <div className="bg-white border-b border-zinc-200 px-4 py-2 flex items-center justify-between shrink-0">
        {/* Left Secondary Nav */}
        <div className="flex items-center space-x-6 text-sm font-medium">
          <button
            onClick={() => setTopTab("ORDERS")}
            className={`pb-1 relative transition-colors ${
              topTab === "ORDERS"
                ? "text-blue-600 font-semibold border-b-2 border-blue-600"
                : "text-zinc-500 hover:text-zinc-800"
            }`}
          >
            Đơn hàng
          </button>
          <button
            onClick={() => setTopTab("NEED_ACTION")}
            className={`pb-1 transition-colors ${
              topTab === "NEED_ACTION"
                ? "text-blue-600 font-semibold border-b-2 border-blue-600"
                : "text-zinc-500 hover:text-zinc-800"
            }`}
          >
            Cần xử lý
          </button>
          <button
            onClick={() => setTopTab("LATE")}
            className={`pb-1 transition-colors ${
              topTab === "LATE"
                ? "text-blue-600 font-semibold border-b-2 border-blue-600"
                : "text-zinc-500 hover:text-zinc-800"
            }`}
          >
            Trễ giao
          </button>
          <button
            onClick={() => setTopTab("LOCATION")}
            className={`pb-1 transition-colors ${
              topTab === "LOCATION"
                ? "text-blue-600 font-semibold border-b-2 border-blue-600"
                : "text-zinc-500 hover:text-zinc-800"
            }`}
          >
            Vị trí
          </button>
        </div>

        {/* Right Actions */}
        <div className="flex items-center space-x-2">
          {/* Refresh button */}
          <button
            onClick={() => fetchOrders()}
            title="Tải lại danh sách"
            className="p-1.5 rounded-md hover:bg-zinc-100 text-zinc-600 border border-zinc-200 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          {/* Date Picker Button */}
          <div className="relative">
            <button
              onClick={() => setIsTimePickerOpen(!isTimePickerOpen)}
              className="flex items-center space-x-1.5 px-2.5 py-1 rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-700 transition-colors"
            >
              <Calendar className="w-3.5 h-3.5 text-zinc-500" />
              <span>Hôm nay</span>
              <ChevronDown className="w-3 h-3 text-zinc-400" />
            </button>
            {isTimePickerOpen && (
              <div className="absolute right-0 top-full mt-1 w-44 bg-white border border-zinc-200 rounded-lg shadow-lg z-50 py-1 text-xs">
                {["Hôm nay", "Hôm qua", "7 ngày qua", "30 ngày qua", "Toàn thời gian"].map((label) => (
                  <button
                    key={label}
                    onClick={() => {
                      setIsTimePickerOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-zinc-100 text-zinc-700"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            title="Bố cục dạng lưới"
            className="p-1.5 rounded-md hover:bg-zinc-100 text-zinc-600 border border-zinc-200"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={handleExportExcel}
            title="Xuất file Excel"
            className="p-1.5 rounded-md hover:bg-zinc-100 text-zinc-600 border border-zinc-200"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <button
            title="Sắp xếp"
            className="p-1.5 rounded-md hover:bg-zinc-100 text-zinc-600 border border-zinc-200"
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
          </button>

          <button
            title="Bộ lọc nâng cao"
            className="p-1.5 rounded-md hover:bg-zinc-100 text-zinc-600 border border-zinc-200"
          >
            <Filter className="w-3.5 h-3.5" />
          </button>

          <button
            title="Lưu bộ lọc"
            className="p-1.5 rounded-md hover:bg-zinc-100 text-zinc-600 border border-zinc-200"
          >
            <Bookmark className="w-3.5 h-3.5" />
          </button>

          <button
            title="Tùy chỉnh cột"
            className="p-1.5 rounded-md hover:bg-zinc-100 text-zinc-600 border border-zinc-200"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 2. Status Pills Row */}
      <div className="bg-white border-b border-zinc-200 px-4 py-2 overflow-x-auto flex items-center space-x-1.5 scrollbar-none shrink-0">
        {statusTabs.map((tab) => {
          const isActive = activeStatusTab === tab.key;
          const count = countsByStatus[tab.key] ?? 0;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveStatusTab(tab.key)}
              className={`px-3 py-1 rounded-sm text-xs font-medium whitespace-nowrap transition-colors flex items-center space-x-1 ${
                isActive
                  ? "border border-blue-600 text-blue-600 bg-white"
                  : "border border-transparent text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              <span>{tab.label}</span>
              <span className={`text-[11px] ml-1 ${isActive ? "text-blue-600 font-semibold" : "text-zinc-400"}`}>
                {count}
              </span>
            </button>
          );
        })}
        <button
          title="Thêm bộ lọc trạng thái"
          className="p-1 text-zinc-400 hover:text-zinc-600 border border-transparent rounded hover:bg-zinc-100"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 3. Table Toolbar (Khi có đơn được chọn) */}
      {selectedOrderIds.length > 0 && (
        <div className="bg-[#f0f9ff] border-b border-blue-200 px-4 py-1.5 flex items-center justify-between animate-fadeIn shrink-0">
          <div className="flex items-center space-x-3">
            {/* Checkbox Master */}
            <input
              type="checkbox"
              checked={selectedOrderIds.length === filteredOrders.length}
              onChange={(e) => handleSelectAll(e.target.checked)}
              className="w-3.5 h-3.5 rounded border-zinc-300 text-blue-600 cursor-pointer"
            />

            {/* Pill "Đã chọn: X [x]" */}
            <div className="flex items-center space-x-1.5 bg-white border border-zinc-200 px-2.5 py-1 rounded text-xs text-zinc-700 shadow-2xs">
              <span>Đã chọn: <strong>{selectedOrderIds.length}</strong></span>
              <button
                onClick={() => setSelectedOrderIds([])}
                className="text-zinc-400 hover:text-zinc-700 ml-1 text-sm leading-none"
              >
                ×
              </button>
            </div>

            {/* Group icon actions: Xe tải (Gửi ĐVVC), Máy in, Thẻ, Thêm */}
            <div className="flex items-center space-x-1 border border-zinc-200 bg-white rounded p-0.5 shadow-2xs">
              {/* Nút Xe Tải: Gửi đơn hàng sang ĐVVC */}
              <div className="relative group">
                <button
                  onClick={() => setIsCarrierModalOpen(true)}
                  className="p-1.5 hover:bg-blue-50 text-blue-600 rounded transition-colors"
                >
                  <Truck className="w-3.5 h-3.5" />
                </button>
                <div className="absolute left-1/2 -translate-x-1/2 bottom-full mb-1.5 hidden group-hover:block bg-zinc-900 text-white text-[11px] py-1 px-2 rounded whitespace-nowrap z-50 shadow-md">
                  Gửi đơn hàng sang ĐVVC
                </div>
              </div>

              {/* Máy in */}
              <div className="relative group">
                <button
                  onClick={() => alert(`Chuẩn bị in ${selectedOrderIds.length} đơn hàng...`)}
                  className="p-1.5 hover:bg-zinc-100 text-zinc-600 rounded transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" />
                </button>
                <div className="absolute left-1/2 -translate-x-1/2 bottom-full mb-1.5 hidden group-hover:block bg-zinc-900 text-white text-[11px] py-1 px-2 rounded whitespace-nowrap z-50 shadow-md">
                  In đơn hàng
                </div>
              </div>

              {/* Gắn thẻ */}
              <div className="relative group">
                <button
                  onClick={() => alert(`Gắn thẻ cho ${selectedOrderIds.length} đơn hàng...`)}
                  className="p-1.5 hover:bg-zinc-100 text-zinc-600 rounded transition-colors"
                >
                  <Tag className="w-3.5 h-3.5" />
                </button>
                <div className="absolute left-1/2 -translate-x-1/2 bottom-full mb-1.5 hidden group-hover:block bg-zinc-900 text-white text-[11px] py-1 px-2 rounded whitespace-nowrap z-50 shadow-md">
                  Gắn thẻ đơn
                </div>
              </div>

              {/* Thao tác khác */}
              <button
                title="Thao tác khác"
                className="p-1.5 hover:bg-zinc-100 text-zinc-600 rounded transition-colors"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Nút Cập nhật nhanh */}
            <button
              onClick={() => {
                bulkUpdateOrdersStatus(selectedOrderIds, "CONFIRMED");
                alert(`Đã xác nhận ${selectedOrderIds.length} đơn hàng!`);
                setSelectedOrderIds([]);
              }}
              className="flex items-center space-x-1 px-2.5 py-1 bg-white border border-zinc-200 hover:bg-zinc-50 rounded text-xs font-medium text-zinc-700 shadow-2xs"
            >
              <Zap className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
              <span>Cập nhật nhanh</span>
            </button>
          </div>

          <div className="text-xs text-zinc-500">
            Chọn các đơn và bấm biểu tượng Xe tải để đẩy sang đơn vị vận chuyển
          </div>
        </div>
      )}

      {/* 4. Table Header & Rows */}
      <div className="flex-1 overflow-auto bg-white">
        <table className="w-full border-collapse text-xs text-left min-w-[1100px]">
          <thead className="bg-[#f8fafc] text-zinc-500 font-semibold border-b border-zinc-200 sticky top-0 z-10 shadow-2xs">
            <tr>
              <th className="py-2.5 px-3 w-8 text-center">
                <input
                  type="checkbox"
                  checked={
                    selectedOrderIds.length > 0 &&
                    selectedOrderIds.length === filteredOrders.length
                  }
                  onChange={(e) => handleSelectAll(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-zinc-300 text-blue-600 cursor-pointer"
                />
              </th>
              <th className="py-2.5 px-3 w-20">ID</th>
              <th className="py-2.5 px-2 w-16">VC</th>
              <th className="py-2.5 px-2 w-28">Thẻ</th>
              <th className="py-2.5 px-3 w-24">Ghi chú</th>
              <th className="py-2.5 px-3 w-40">Khách hàng</th>
              <th className="py-2.5 px-3 w-48">SĐT</th>
              <th className="py-2.5 px-3 w-56">Nhận hàng</th>
              <th className="py-2.5 px-3 w-36">Ghi chú ĐVVC</th>
              <th className="py-2.5 px-3 w-40">Sản phẩm</th>
              <th className="py-2.5 px-3 w-28">Cập nhật TT</th>
              <th className="py-2.5 px-3 w-32">Trạng thái</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-zinc-100 text-zinc-800">
            {filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={12} className="py-12 text-center text-zinc-400">
                  Không tìm thấy đơn hàng nào phù hợp bộ lọc
                </td>
              </tr>
            ) : (
              filteredOrders.map((o) => {
                const isSelected = selectedOrderIds.includes(o.id);
                const code = o.code || o.orderCode || o.id.replace(/^order_/, "");
                const { time } = formatUpdateTime(o.updatedAt || o.createdAt);
                const hasItems = o.items && o.items.length > 0;
                const isStatusMenuOpen = statusDropdownOpen === o.id;

                return (
                  <tr
                    key={o.id}
                    className={`hover:bg-zinc-50/70 transition-colors ${
                      isSelected ? "bg-blue-50/40" : ""
                    }`}
                  >
                    {/* Checkbox */}
                    <td className="py-2.5 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectOrder(o.id)}
                        className="w-3.5 h-3.5 rounded border-zinc-300 text-blue-600 cursor-pointer"
                      />
                    </td>

                    {/* ID */}
                    <td className="py-2.5 px-3">
                      <div className="flex items-center space-x-1">
                        {/* Facebook icon */}
                        <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-[9px] shrink-0">
                          f
                        </span>
                        <span
                          onClick={() => setSelectedOrderToEdit(o)}
                          className="font-semibold text-blue-600 hover:underline cursor-pointer"
                          title="Bấm để mở và sửa toàn bộ thông tin đơn hàng chuẩn Pancake"
                        >
                          {code}
                        </span>
                      </div>
                    </td>

                    {/* VC (Vận chuyển) */}
                    <td className="py-2.5 px-2">
                      {o.carrierProvider ? (
                        <span className="inline-flex items-center space-x-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#800020] text-white select-none">
                          <span>{o.carrierProvider}</span>
                          <span>✓</span>
                        </span>
                      ) : null}
                    </td>

                    {/* Thẻ (Tags) */}
                    <td className="py-2.5 px-2">
                      {o.tags && o.tags.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {o.tags.map((t, idx) => (
                            <span
                              key={idx}
                              className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-100 text-zinc-600 border border-zinc-200 select-none whitespace-nowrap"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </td>

                    {/* Ghi chú */}
                    <td className="py-2.5 px-3 text-zinc-500 truncate max-w-[100px]" title={o.internalNote || ""}>
                      {o.internalNote || ""}
                    </td>

                    {/* Khách hàng - Bấm vào để sửa thông tin đơn hàng chuẩn Pancake */}
                    <td className="py-2.5 px-3">
                      <div
                        onClick={() => setSelectedOrderToEdit(o)}
                        className="flex items-center space-x-2 cursor-pointer group/cust hover:opacity-95"
                        title="Bấm vào tên khách để mở bảng sửa chi tiết thông tin đơn hàng chuẩn Pancake"
                      >
                        <CustomerAvatar
                          name={o.customerName}
                          avatar={o.customerAvatar}
                          customerId={o.customerId}
                          sizeClassName="w-6 h-6"
                          showBadge={false}
                          clickable={false}
                        />
                        <span className="font-semibold text-zinc-800 group-hover/cust:text-blue-600 group-hover/cust:underline truncate max-w-[130px] flex items-center space-x-1">
                          <span>{o.customerName}</span>
                          <Edit className="w-3 h-3 text-zinc-400 group-hover/cust:text-blue-600 opacity-60 group-hover/cust:opacity-100 transition-opacity shrink-0" />
                        </span>
                      </div>
                    </td>

                    {/* SĐT + Nhà mạng SIM */}
                    <td className="py-2.5 px-3">
                      <div className="flex items-center space-x-1.5">
                        <span className="font-mono text-zinc-800">{o.customerPhone || "-"}</span>
                        {o.customerPhone && renderSimCarrierBadge(o.customerPhone)}
                      </div>
                    </td>

                    {/* Nhận hàng (Địa chỉ) */}
                    <td
                      className="py-2.5 px-3 text-zinc-600 truncate max-w-[220px]"
                      title={o.customerAddress || o.fullAddress || ""}
                    >
                      {o.customerAddress || o.fullAddress || "-"}
                    </td>

                    {/* Ghi chú ĐVVC */}
                    <td className="py-2.5 px-3 text-zinc-500 truncate max-w-[130px]" title={o.carrierNote || ""}>
                      {o.carrierNote || "-"}
                    </td>

                    {/* Sản phẩm: Hover để hiển thị danh sách sản phẩm */}
                    <td className="py-2.5 px-3">
                      {!hasItems ? (
                        <span className="text-red-600 font-normal">Chưa có sản phẩm</span>
                      ) : (
                        <div className="relative group/prod inline-block">
                          <span className="text-blue-600 font-normal hover:underline cursor-pointer">
                            Nhiều sản phẩm
                          </span>

                          {/* Tooltip / Popover danh sách sản phẩm khi di chuột */}
                          <div className="absolute left-0 top-full mt-1 hidden group-hover/prod:block bg-white border border-zinc-200 rounded-lg p-3 shadow-xl z-50 min-w-[160px] text-xs pointer-events-none animate-fadeIn">
                            <div className="space-y-1.5">
                              {o.items.map((it, idx) => (
                                <div
                                  key={idx}
                                  className="flex items-center justify-between space-x-4 border-b border-zinc-50 last:border-none pb-1 last:pb-0"
                                >
                                  <span className="font-medium text-zinc-800">{it.productName || it.sku}</span>
                                  <span className="text-zinc-500 font-mono">x {it.quantity}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </td>

                    {/* Cập nhật TT */}
                    <td className="py-2.5 px-3">
                      <div className="flex items-center space-x-1 text-zinc-700">
                        <span className="font-mono">{time}</span>
                        <span className="w-4 h-4 rounded-full bg-[#008080] text-white flex items-center justify-center font-bold text-[8px] select-none">
                          HT
                        </span>
                      </div>
                    </td>

                    {/* Trạng thái Dropdown */}
                    <td className="py-2.5 px-3 relative">
                      <button
                        onClick={() => setStatusDropdownOpen(isStatusMenuOpen ? null : o.id)}
                        className={`px-3 py-1 rounded text-xs font-medium flex items-center justify-between w-28 text-white select-none transition-colors ${
                          o.status === "SHIPPED"
                            ? "bg-[#d97706] hover:bg-[#b45309]" // Cam cho Đã gửi hàng
                            : "bg-[#008080] hover:bg-[#006666]" // Teal cho Mới
                        }`}
                      >
                        <span>{o.status === "SHIPPED" ? "Đã gửi hàng" : "Mới"}</span>
                        <ChevronDown className="w-3 h-3 ml-1" />
                      </button>

                      {/* Dropdown Menu chuyển trạng thái */}
                      {isStatusMenuOpen && (
                        <div className="absolute right-3 top-full mt-1 w-36 bg-white border border-zinc-200 rounded-lg shadow-xl z-50 py-1 text-xs">
                          {[
                            { key: "NEW", label: "Mới" },
                            { key: "CONFIRMED", label: "Đã xác nhận" },
                            { key: "PACKING", label: "Đóng hàng" },
                            { key: "SHIPPED", label: "Đã gửi hàng" },
                            { key: "DELIVERED", label: "Đã nhận" },
                            { key: "RETURNED", label: "Đã hoàn" },
                          ].map((st) => (
                            <button
                              key={st.key}
                              onClick={() => {
                                updateOrderStatus(o.id, st.key as OrderStatus);
                                setStatusDropdownOpen(null);
                              }}
                              className={`w-full text-left px-3 py-1.5 hover:bg-zinc-100 flex items-center justify-between ${
                                o.status === st.key ? "font-semibold text-blue-600" : "text-zinc-700"
                              }`}
                            >
                              <span>{st.label}</span>
                              {o.status === st.key && <Check className="w-3.5 h-3.5" />}
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 5. Modal: Gửi đơn hàng sang Đơn vị vận chuyển (ĐVVC) */}
      {isCarrierModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl border border-zinc-200 max-w-md w-full p-5 space-y-4 shadow-2xl animate-scaleUp">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Truck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-semibold text-zinc-900 text-sm">Gửi đơn hàng sang ĐVVC</h3>
                  <p className="text-xs text-zinc-500">
                    Đang chọn <strong>{selectedOrderIds.length}</strong> đơn hàng để gửi vận chuyển
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsCarrierModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              {/* Chọn ĐVVC */}
              <div>
                <label className="text-zinc-700 font-medium block mb-1">
                  Đơn vị vận chuyển <span className="text-red-500">*</span>
                </label>
                <select
                  value={selectedCarrier}
                  onChange={(e) => setSelectedCarrier(e.target.value as CarrierProvider)}
                  className="w-full p-2 border border-zinc-200 rounded-lg bg-white text-zinc-800 outline-hidden font-medium"
                >
                  <option value="SPX">Shopee Xpress (SPX)</option>
                  <option value="GHN">Giao Hàng Nhanh (GHN)</option>
                  <option value="GHTK">Giao Hàng Tiết Kiệm (GHTK)</option>
                  <option value="VIETTEL_POST">Viettel Post</option>
                  <option value="JT_EXPRESS">J&T Express</option>
                </select>
              </div>

              {/* Kho lấy hàng */}
              <div>
                <label className="text-zinc-700 font-medium block mb-1">Kho xuất hàng</label>
                <select className="w-full p-2 border border-zinc-200 rounded-lg bg-white text-zinc-800 outline-hidden">
                  <option value="wh_default">Kho Tổng - Gia vị Kinh Môn</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Ghi chú ĐVVC */}
              <div>
                <label className="text-zinc-700 font-medium block mb-1">Ghi chú cho ĐVVC</label>
                <input
                  type="text"
                  value={carrierNote}
                  onChange={(e) => setCarrierNote(e.target.value)}
                  placeholder="Ví dụ: Đơn vị vận chuyển lấy hàng..."
                  className="w-full p-2 border border-zinc-200 rounded-lg text-zinc-800 outline-hidden"
                />
              </div>

              {/* Tùy chọn kiểm hàng */}
              <div className="p-3 bg-zinc-50 border border-zinc-200 rounded-lg space-y-2">
                <label className="flex items-center space-x-2 cursor-pointer">
                  <input
                    type="radio"
                    name="checkItem"
                    defaultChecked
                    className="text-blue-600"
                  />
                  <span>Cho khách xem hàng, không cho thử</span>
                </label>
                <label className="flex items-center space-x-2 cursor-pointer">
                  <input type="radio" name="checkItem" className="text-blue-600" />
                  <span>Cho khách thử hàng</span>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end space-x-2 pt-3 border-t border-zinc-100">
              <button
                onClick={() => setIsCarrierModalOpen(false)}
                className="px-3.5 py-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-50 text-xs font-medium text-zinc-700"
              >
                Hủy bỏ
              </button>
              <button
                onClick={handleConfirmPushToCarrier}
                className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs flex items-center space-x-1.5"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>Xác nhận gửi sang ĐVVC</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Chỉnh Sửa Thông Tin Khách Hàng & Đơn Hàng */}
      {editingOrderCustomer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-zinc-200 w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between bg-zinc-50/70">
              <div className="flex items-center space-x-2">
                <User className="w-4 h-4 text-blue-600" />
                <div>
                  <h3 className="font-bold text-sm text-zinc-900">
                    Sửa thông tin khách hàng
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Đơn hàng #{editingOrderCustomer.code || (editingOrderCustomer as any).orderCode}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrderCustomer(null)}
                className="text-zinc-400 hover:text-zinc-600 p-1 rounded-lg hover:bg-zinc-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveOrderCustomer} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Tên khách hàng <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={editCustName}
                    onChange={(e) => setEditCustName(e.target.value)}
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
                    value={editCustPhone}
                    onChange={(e) => setEditCustPhone(e.target.value)}
                    placeholder="Ví dụ: 0987654321..."
                    className="w-full pl-8 pr-3 py-2 bg-white border border-zinc-300 rounded-lg text-xs font-semibold text-zinc-900 tabular-nums focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                {editCustPhone && (
                  <div className="mt-1 flex items-center space-x-1.5">
                    <span className="text-[10px] text-zinc-500">Nhà mạng:</span>
                    {renderSimCarrierBadge(editCustPhone)}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Địa chỉ giao hàng đầy đủ
                </label>
                <textarea
                  rows={3}
                  value={editCustAddress}
                  onChange={(e) => setEditCustAddress(e.target.value)}
                  placeholder="Số nhà, tên đường, phường/xã, quận/huyện, tỉnh/thành phố..."
                  className="w-full p-2.5 bg-white border border-zinc-300 rounded-lg text-xs text-zinc-900 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-none leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Ghi chú đơn hàng / In ấn
                </label>
                <textarea
                  rows={2}
                  value={editCustNote}
                  onChange={(e) => setEditCustNote(e.target.value)}
                  placeholder="Ghi chú in trên gói hàng hoặc dặn shipper..."
                  className="w-full p-2.5 bg-white border border-zinc-300 rounded-lg text-xs text-zinc-900 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-none"
                />
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setEditingOrderCustomer(null)}
                  className="px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 rounded-lg cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white text-xs font-semibold rounded-lg shadow-xs cursor-pointer transition-all"
                >
                  Lưu thông tin
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Chỉnh Sửa Chi Tiết Toàn Diện Đơn Hàng Chuẩn Pancake */}
      <OrderPancakeDetailModal
        isOpen={!!selectedOrderToEdit}
        order={selectedOrderToEdit}
        onClose={() => setSelectedOrderToEdit(null)}
        onSave={() => {
          setSelectedOrderToEdit(null);
        }}
      />
    </div>
  );
}
