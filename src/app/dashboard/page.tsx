"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import {
  DollarSign,
  ShoppingBag,
  TrendingUp,
  TrendingDown,
  MessageSquare,
  Boxes,
  ArrowRight,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import { CustomerAvatar } from "@/components/conversations/CustomerAvatar";

export default function DashboardPage() {
  const { orders, products, conversations, channels, fetchOrders } = useCrmStore(
    useShallow((s) => ({ orders: s.orders, products: s.products, conversations: s.conversations, channels: s.channels, fetchOrders: s.fetchOrders }))
  );
  // Dashboard can tong hop toan bo don: tu tai, bootstrap khong tai nua.
  useEffect(() => { void fetchOrders(); }, [fetchOrders]);

  const totalRevenue = orders.reduce(
    (sum, o) => sum + (o.totalAmount ?? o.codAmount ?? 0),
    0
  );
  const deliveredOrders = orders.filter((o) => o.status === "DELIVERED").length;
  const returnedOrders = orders.filter((o) => o.status === "RETURNED").length;
  const shippingOrders = orders.filter((o) => o.status === "SHIPPED").length;
  const newOrders = orders.filter((o) => o.status === "NEW").length;

  const returnRate =
    orders.length > 0 ? ((returnedOrders / orders.length) * 100).toFixed(1) : "0.0";
  const successRate =
    orders.length > 0 ? (((deliveredOrders) / orders.length) * 100).toFixed(1) : "100.0";

  const renderStatusBadge = (status: string) => {
    switch (status) {
      case "DELIVERED":
        return (
          <span className="flex items-center gap-1.5 whitespace-nowrap font-medium text-[#424245]">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <span>Thành công</span>
          </span>
        );
      case "SHIPPED":
        return (
          <span className="flex items-center gap-1.5 whitespace-nowrap font-medium text-[#424245]">
            <span className="w-2 h-2 rounded-full bg-[#0071E3] shrink-0" />
            <span>Đang giao</span>
          </span>
        );
      case "RETURNED":
        return (
          <span className="flex items-center gap-1.5 whitespace-nowrap font-medium text-[#424245]">
            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
            <span>Hoàn hàng</span>
          </span>
        );
      default:
        return (
          <span className="flex items-center gap-1.5 whitespace-nowrap font-medium text-[#424245]">
            <span className="w-2 h-2 rounded-full bg-[#0071E3] shrink-0" />
            <span>Đang xử lý</span>
          </span>
        );
    }
  };

  return (
    <div className="min-h-[calc(100vh-56px)] bg-white p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-[18px] border border-[#D2D2D7]/90 shadow-none">
        <div>
          <h1 className="text-[17px] font-medium text-[#1D1D1F] tracking-tight">
            Báo cáo Hiệu suất & Doanh thu
          </h1>
          <p className="text-xs text-[#6E6E73] mt-0.5">
            Tổng quan đa kênh bán hàng Facebook Fanpage, trạng thái vận chuyển và chỉ số chuyển đổi
          </p>
        </div>
        <div className="flex items-center space-x-2">
          <Link
            href="/orders"
            className="h-9 px-4 bg-[#0071E3] hover:bg-[#0077ED] text-white rounded-full text-[13px] font-medium flex items-center space-x-1.5 shadow-none transition-colors cursor-pointer"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Quản lý đơn hàng</span>
          </Link>
          <Link
            href="/conversations"
            className="h-9 px-4 bg-white border border-[#D2D2D7] text-[#424245] hover:bg-white rounded-full text-[13px] font-medium flex items-center space-x-1.5 transition-colors cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#515154]" />
            <span>Xem tin nhắn</span>
          </Link>
        </div>
      </div>

      {/* KPI Bento Cards (Density 8/10) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Doanh thu */}
        <div className="bg-white p-4 rounded-[18px] border border-[#D2D2D7]/90 shadow-none space-y-2 hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#6E6E73]">Tổng doanh thu bán hàng</span>
            <div className="w-8 h-8 rounded-lg bg-[#F5F5F7] text-[#424245] flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-medium text-[#1D1D1F] tracking-tight tabular-nums">
            {totalRevenue.toLocaleString("vi-VN")}₫
          </p>
          <div className="flex items-center space-x-1.5 text-xs text-[#6E6E73]">
            <span className="inline-flex items-center text-emerald-600 font-medium">
              <TrendingUp className="w-3 h-3 mr-0.5" /> +100%
            </span>
            <span>từ {orders.length} đơn phát sinh</span>
          </div>
        </div>

        {/* Tổng số đơn */}
        <div className="bg-white p-4 rounded-[18px] border border-[#D2D2D7]/90 shadow-none space-y-2 hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#6E6E73]">Tổng số đơn hàng</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-medium text-[#1D1D1F] tracking-tight tabular-nums">
            {orders.length}
          </p>
          <div className="flex items-center space-x-2 text-xs text-[#6E6E73]">
            <span className="text-emerald-600 font-medium">{deliveredOrders} đã giao</span>
            <span>•</span>
            <span className="text-[#424245] font-medium">{shippingOrders} đang giao</span>
          </div>
        </div>

        {/* Tỷ lệ hoàn hàng */}
        <div className="bg-white p-4 rounded-[18px] border border-[#D2D2D7]/90 shadow-none space-y-2 hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#6E6E73]">Tỷ lệ hoàn trả hàng</span>
            <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <TrendingDown className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-medium text-[#1D1D1F] tracking-tight tabular-nums">
            {returnRate}%
          </p>
          <div className="flex items-center space-x-1.5 text-xs text-[#6E6E73]">
            <span className="text-rose-600 font-medium">{returnedOrders} đơn hoàn</span>
            <span>•</span>
            <span>Tỷ lệ thành công: {successRate}%</span>
          </div>
        </div>

        {/* Hội thoại & Fanpage */}
        <div className="bg-white p-4 rounded-[18px] border border-[#D2D2D7]/90 shadow-none space-y-2 hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#6E6E73]">Hội thoại tương tác</span>
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-medium text-[#1D1D1F] tracking-tight tabular-nums">
            {conversations.length}
          </p>
          <div className="flex items-center space-x-1.5 text-xs text-[#6E6E73]">
            <span className="font-medium text-[#424245]">{channels.length} Fanpage</span>
            <span>•</span>
            <span>{products.length} mã sản phẩm</span>
          </div>
        </div>
      </div>

      {/* Grid: Recent Orders (Dense Table) & Quick Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Orders Summary Table (2 cols) */}
        <div className="lg:col-span-2 bg-[#F5F5F7] rounded-[18px]/90 shadow-none overflow-hidden flex flex-col">
          <div className="p-3.5 border-b border-[#D2D2D7]/90 flex items-center justify-between bg-white/50">
            <div className="flex items-center space-x-2">
              <ShoppingBag className="w-4 h-4 text-[#424245]" />
              <h2 className="text-[13px] font-medium text-[#1D1D1F]">Đơn hàng mới nhất</h2>
            </div>
            <Link
              href="/orders"
              className="text-xs text-[#424245] hover:text-[#1D1D1F] font-medium flex items-center space-x-1 transition-colors"
            >
              <span>Xem tất cả</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {orders.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#86868B]">
              Chưa có phát sinh đơn hàng nào
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-white border-b border-[#D2D2D7]/90 text-xs uppercase tracking-wide text-[#6E6E73] font-medium">
                  <tr>
                    <th className="py-3 px-3.5 whitespace-nowrap">Mã đơn</th>
                    <th className="py-3 px-3 whitespace-nowrap">Khách hàng</th>
                    <th className="py-3 px-3 whitespace-nowrap">Điện thoại</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Tổng COD</th>
                    <th className="py-3 px-3.5 text-center whitespace-nowrap">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.slice(0, 8).map((o) => (
                    <tr key={o.id} className="hover:bg-white/70 transition-colors">
                      <td className="py-3 px-3.5 font-mono font-medium text-[#424245] whitespace-nowrap">
                        {o.code || (o as any).orderCode || `#DH-${o.id.slice(-4)}`}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center space-x-2">
                          <CustomerAvatar
                            name={o.customerName}
                            avatar={o.customerAvatar}
                            customerId={o.customerId}
                            sizeClassName="w-6 h-6"
                            showBadge={false}
                            clickable={false}
                          />
                          <span className="font-medium text-[#1D1D1F] truncate max-w-[140px]">
                            {o.customerName}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-[#515154] tabular-nums whitespace-nowrap">
                        {o.customerPhone || "-"}
                      </td>
                      <td className="py-3 px-3 text-right font-medium text-[#1D1D1F] tabular-nums whitespace-nowrap">
                        {(o.codAmount ?? o.totalAmount ?? 0).toLocaleString("vi-VN")}₫
                      </td>
                      <td className="py-3 px-3.5 text-center whitespace-nowrap">
                        {renderStatusBadge(o.status)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Widgets: Fast Operations & Inventory Summary */}
        <div className="space-y-4">
          {/* Quick Operations Widget */}
          <div className="bg-white p-4 rounded-[18px] border border-[#D2D2D7]/90 shadow-none space-y-3">
            <h3 className="text-[13px] font-medium text-[#1D1D1F] flex items-center space-x-2">
              <Boxes className="w-4 h-4 text-[#424245]" />
              <span>Thao tác nhanh</span>
            </h3>
            <div className="grid grid-cols-1 gap-2">
              <Link
                href="/conversations"
                className="p-2.5 rounded-lg border border-[#D2D2D7] hover:border-blue-500 hover:bg-[#F5F5F7]/40 transition-all flex items-center justify-between group"
              >
                <div>
                  <p className="text-[13px] font-medium text-[#1D1D1F] group-hover:text-[#424245]">
                    Tạo đơn trong chat
                  </p>
                  <p className="text-xs text-[#6E6E73]">
                    Lên đơn tức thì khi tư vấn khách
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-[#86868B] group-hover:text-[#424245] group-hover:translate-x-0.5 transition-all" />
              </Link>

              <Link
                href="/products"
                className="p-2.5 rounded-lg border border-[#D2D2D7] hover:border-emerald-500 hover:bg-emerald-50/40 transition-all flex items-center justify-between group"
              >
                <div>
                  <p className="text-[13px] font-medium text-[#1D1D1F] group-hover:text-emerald-700">
                    Quản lý kho hàng & Giá
                  </p>
                  <p className="text-xs text-[#6E6E73]">
                    {products.length} sản phẩm đang sẵn hàng
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-[#86868B] group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all" />
              </Link>

              <Link
                href="/settings"
                className="p-2.5 rounded-lg border border-[#D2D2D7] hover:border-slate-400 hover:bg-white transition-all flex items-center justify-between group"
              >
                <div>
                  <p className="text-[13px] font-medium text-[#1D1D1F]">
                    Cấu hình Fanpage & Token
                  </p>
                  <p className="text-xs text-[#6E6E73]">
                    Đồng bộ Webhook Meta Graph API
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-[#86868B] group-hover:translate-x-0.5 transition-all" />
              </Link>
            </div>
          </div>

          {/* Connected Fanpages Summary */}
          <div className="bg-white p-4 rounded-[18px] border border-[#D2D2D7]/90 shadow-none space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-medium text-[#1D1D1F]">Fanpage kết nối</h3>
              <span className="text-xs px-2 py-0.5 rounded-full bg-[#F5F5F7] text-[#1D1D1F] font-medium border border-[#D2D2D7]">
                {channels.length} trang
              </span>
            </div>
            <div className="space-y-1.5">
              {channels.map((ch) => (
                <div
                  key={ch.id}
                  className="flex items-center justify-between p-2 rounded-lg bg-white border border-[#D2D2D7]/70 text-xs"
                >
                  <div className="flex items-center space-x-2 truncate">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <span className="font-medium text-[#1D1D1F] truncate">{ch.name}</span>
                  </div>
                  <span className="text-xs text-[#86868B] font-mono shrink-0">
                    ID: {ch.id.replace(/^fb_/, "")}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
