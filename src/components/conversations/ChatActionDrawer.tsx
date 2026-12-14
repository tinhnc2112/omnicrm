"use client";

import React, { useEffect, useState } from "react";
import {
  Search,
  EyeOff,
  Copy,
  ListFilter,
  Users,
  ShoppingBag,
  ChevronRight,
  X,
} from "lucide-react";
import { CustomerReturnHistoryItem, Order, OrderStatus } from "@/types";

// Menu hanh dong trong khung chat (man 2, chi mobile): truot tu phai,
// phu 86% man hinh. Phan tren: don hang gan day cua khach (dung dung phan
// "Don hang cua khach" cua cot phai). Phan duoi: chi cac chuc nang co ban
// da co tren app web — khong them chuc nang chi co tren Pancake
// (dinh chinh 03/12: bo 7 muc chi bao "chua ho tro").
const STATUS_LABEL: Record<string, string> = {
  NEW: "Mới",
  PENDING_STOCK: "Chờ hàng",
  CONFIRMED: "Đã xác nhận",
  PACKING: "Đang đóng hàng",
  WAITING_SHIPPER: "Chờ chuyển hàng",
  SHIPPED: "Đã gửi hàng",
  DELIVERED: "Đã nhận",
  PAID: "Đã thu tiền",
  RETURNING: "Đang hoàn",
  EXCHANGING: "Đang đổi",
  PARTIAL_RETURN: "Hoàn 1 phần",
  RETURNED: "Đã hoàn",
  CANCELLED: "Đã hủy",
};

// Mau pill trang thai don da chot (giong mau Pancake gui):
// Moi #08979C, Cho chuyen hang #EB2F96, Da gui hang #FA8C16,
// Da nhan #52C41A, Da huy #F5222D.
const STATUS_BG: Record<string, string> = {
  NEW: "#08979C",
  PENDING_STOCK: "#FAAD14",
  CONFIRMED: "#1890FF",
  PACKING: "#722ED1",
  WAITING_SHIPPER: "#EB2F96",
  SHIPPED: "#FA8C16",
  DELIVERED: "#52C41A",
  PAID: "#13C2C2",
  RETURNING: "#F5222D",
  EXCHANGING: "#F5222D",
  PARTIAL_RETURN: "#F5222D",
  RETURNED: "#8C8C8C",
  CANCELLED: "#F5222D",
};

export interface ChatActionDrawerProps {
  open: boolean;
  onClose: () => void;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerTotalOrders: number;
  customerTotalSpent: number;
  customerReturnRate: number;
  customerReturnHistory?: CustomerReturnHistoryItem[];
  customerNotes?: string;
  profileUrl: string;
  orders: Order[];
  ordersLoading: boolean;
  onViewOrder: (o: Order) => void;
  onSearch: () => void;
  onMarkUnread: () => void;
  onShowAllConversations: () => void;
  onCreateOrder: () => void;
  onCreateOrderPOS: () => void;
  showToast: (msg: string) => void;
}

export function ChatActionDrawer(props: ChatActionDrawerProps) {
  const {
    open,
    onClose,
    customerName,
    customerPhone,
    customerAddress,
    customerTotalOrders,
    customerTotalSpent,
    customerReturnRate,
    customerReturnHistory,
    customerNotes,
    profileUrl,
    orders,
    ordersLoading,
    onViewOrder,
    onSearch,
    onMarkUnread,
    onShowAllConversations,
    onCreateOrder,
    onCreateOrderPOS,
    showToast,
  } = props;
  const [showCustomerInfo, setShowCustomerInfo] = useState(false);

  // Component van mount khi dong (tra null) nen state mo rong se giu
  // nguyen qua cac lan mo — reset khi dong de lan mo sau sach.
  useEffect(() => {
    if (!open) setShowCustomerInfo(false);
  }, [open ]);

  if (!open) return null;

  const handleCopyLink = async () => {
    const url = (profileUrl || "").trim();
    if (!url) {
      showToast("Không có liên kết hội thoại để sao chép");
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast("Đã sao chép liên kết hội thoại");
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = url;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        showToast("Đã sao chép liên kết hội thoại");
      } catch {
        showToast("Không sao chép được liên kết");
      }
    }
    onClose();
  };

  // 1 muc hanh dong trong menu (icon + nhan; muc do thi chu do).
  const item = (
    key: string,
    icon: React.ReactNode,
    label: string,
    onClick: () => void,
    danger?: boolean
  ) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-3.5 px-4 py-3 text-left active:bg-[#F5F5F7] cursor-pointer"
    >
      <span className={`w-6 h-6 shrink-0 flex items-center justify-center ${danger ? "text-[#F5222D]" : "text-[#424245]"}`}>
        {icon}
      </span>
      <span className={`text-[15px] ${danger ? "text-[#F5222D]" : "text-[#1D1D1F]"}`}>{label}</span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-label="Hành động hội thoại">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="absolute right-0 top-0 h-full w-[86%] max-w-[340px] bg-white shadow-xl overflow-y-auto animate-in slide-in-from-right duration-200">
        {/* Nut dong */}
        <div className="sticky top-0 z-10 flex items-center justify-end bg-white/95 backdrop-blur px-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng menu"
            className="w-9 h-9 flex items-center justify-center rounded-full text-[#6E6E73] active:bg-[#F5F5F7] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Don hang gan day cua khach */}
        <div className="px-4 pt-1 pb-2">
          <div className="text-[13px] font-medium tracking-wide text-[#6E6E73]">
            ĐƠN HÀNG GẦN ĐÂY ({orders.length})
          </div>
          <div className="mt-2 divide-y divide-[#F0F0F0]">
            {ordersLoading && orders.length === 0 ? (
              <div className="py-3 text-sm text-[#86868B]">Đang tải đơn hàng...</div>
            ) : orders.length === 0 ? (
              <div className="py-3 text-sm text-[#86868B]">Khách chưa có đơn hàng nào</div>
            ) : (
              orders.slice(0, 5).map((o) => {
                const code = o.code || (o as any).orderCode || o.id.replace(/^order_/, "");
                const bg = STATUS_BG[o.status as string] || "#8C8C8C";
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onViewOrder(o);
                    }}
                    className="w-full flex items-center gap-2 py-2.5 text-left active:bg-[#F5F5F7] cursor-pointer"
                  >
                    <span className="text-[15px] text-[#1D1D1F]">#</span>
                    <span className="text-[15px] font-medium text-[#1D1D1F]">{code}</span>
                    <span className="ml-auto shrink-0 text-[12px] font-medium text-white rounded px-2 py-0.5" style={{ backgroundColor: bg }}>
                      {STATUS_LABEL[o.status as string] || o.status}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="h-2 bg-[#F5F5F7]" />

        {/* Chon hanh dong */}
        <div className="py-1">
          <div className="px-4 pt-2 pb-1 text-[13px] font-medium tracking-wide text-[#6E6E73]">
            CHỌN HÀNH ĐỘNG
          </div>
          {item("search", <Search className="w-5 h-5" />, "Tìm kiếm", () => {
            onClose();
            onSearch();
          })}
          {item("unread", <EyeOff className="w-5 h-5" />, "Đánh dấu chưa đọc", () => {
            onClose();
            onMarkUnread();
          })}
          {item("copy", <Copy className="w-5 h-5" />, "Sao chép liên kết hội thoại", handleCopyLink)}
          {item("all", <ListFilter className="w-5 h-5" />, "Tất cả hội thoại người này", () => {
            onClose();
            onShowAllConversations();
          })}
          <button
            type="button"
            onClick={() => setShowCustomerInfo((v) => !v)}
            className="w-full flex items-center gap-3.5 px-4 py-3 text-left active:bg-[#F5F5F7] cursor-pointer"
            aria-expanded={showCustomerInfo}
          >
            <span className="w-6 h-6 shrink-0 flex items-center justify-center text-[#424245]">
              <Users className="w-5 h-5" />
            </span>
            <span className="text-[15px] text-[#1D1D1F] flex-1">Thông tin khách hàng</span>
            <ChevronRight className={`w-4 h-4 text-[#86868B] transition-transform ${showCustomerInfo ? "rotate-90" : ""}`} />
          </button>
          {showCustomerInfo && (
            <div className="mx-4 mb-2 rounded-[12px] bg-[#F5F5F7] px-3.5 py-3 space-y-1.5 text-sm">
              <div className="font-medium text-[#1D1D1F]">{customerName || "Khách Hàng Facebook"}</div>
              {customerPhone ? (
                <a href={`tel:${customerPhone}`} className="block text-[#0071E3] tabular-nums">
                  {customerPhone}
                </a>
              ) : (
                <div className="text-[#86868B]">Chưa có SĐT</div>
              )}
              {customerAddress ? (
                <div className="text-[#424245] leading-snug">{customerAddress}</div>
              ) : null}
              <div className="flex justify-between text-[#6E6E73]">
                <span>Tổng đơn</span>
                <span className="font-medium text-[#1D1D1F] tabular-nums">{customerTotalOrders}</span>
              </div>
              <div className="flex justify-between text-[#6E6E73]">
                <span>Tổng tiền</span>
                <span className="font-medium text-[#1D1D1F] tabular-nums">
                  {(customerTotalSpent || 0).toLocaleString("vi-VN")}đ
                </span>
              </div>
              {(customerReturnHistory?.length || 0) > 0 && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-red-800">
                  <div className="font-semibold">Khách từng hoàn {customerReturnHistory?.length} đơn</div>
                  {customerReturnHistory?.slice(0, 3).map((h) => (
                    <div key={h.id} className="text-xs mt-0.5">
                      Đơn {h.orderCode} · {h.status === "RETURNING" ? "Đang hoàn hàng" : h.status === "PARTIAL_RETURN" ? "Hoàn 1 phần" : "Đã hoàn hàng"}
                      {h.trackingCode ? ` · ${h.trackingCode}` : ""}
                    </div>
                  ))}
                </div>
              )}
              <div className="flex justify-between text-[#6E6E73]">
                <span>Tỉ lệ hoàn</span>
                <span className="font-medium text-[#1D1D1F] tabular-nums">{customerReturnRate || 0}%</span>
              </div>
              {customerNotes ? (
                <div className="pt-1 border-t border-[#D2D2D7] text-[#424245] leading-snug">
                  {customerNotes}
                </div>
              ) : null}
            </div>
          )}
          {item("create", <ShoppingBag className="w-5 h-5" />, "Tạo đơn", () => {
            onClose();
            onCreateOrder();
          })}
          <button
            type="button"
            onClick={() => {
              onClose();
              onCreateOrderPOS();
            }}
            className="w-full flex items-center gap-3.5 px-4 py-3 text-left active:bg-[#F5F5F7] cursor-pointer"
          >
            <span className="w-6 h-6 shrink-0 flex items-center justify-center rounded-full bg-[#0071E3] text-white text-[13px] font-bold">
              P
            </span>
            <span className="text-[15px] text-[#1D1D1F]">Tạo đơn với POS</span>
          </button>
          <div className="h-6" />
        </div>
      </div>
    </div>
  );
}
