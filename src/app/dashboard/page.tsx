"use client";

import React from "react";
import Link from "next/link";
import {
  DollarSign,
  ShoppingBag,
  TrendingUp,
  TrendingDown,
  MessageSquare,
  Boxes,
  ArrowRight,
  Truck,
  CheckCircle2,
  Clock,
  AlertCircle,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { CustomerAvatar } from "@/components/conversations/CustomerAvatar";

export default function DashboardPage() {
  const { orders, products, conversations, channels } = useCrmStore();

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
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
            <span>Thành công</span>
          </span>
        );
      case "SHIPPED":
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
            <Truck className="w-3 h-3 text-blue-600" />
            <span>Đang giao</span>
          </span>
        );
      case "RETURNED":
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
            <AlertCircle className="w-3 h-3 text-rose-600" />
            <span>Hoàn hàng</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
            <Clock className="w-3 h-3 text-slate-500" />
            <span>Đang xử lý</span>
          </span>
        );
    }
  };

  return (
    <div className="min-h-[calc(100vh-56px)] bg-slate-50 p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs">
        <div>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight">
            Báo cáo Hiệu suất & Doanh thu
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Tổng quan đa kênh bán hàng Facebook Fanpage, trạng thái vận chuyển và chỉ số chuyển đổi
          </p>
        </div>
        <div className="flex items-center space-x-2">
          <Link
            href="/orders"
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Quản lý đơn hàng</span>
          </Link>
          <Link
            href="/conversations"
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5 text-slate-600" />
            <span>Xem tin nhắn</span>
          </Link>
        </div>
      </div>

      {/* KPI Bento Cards (Density 8/10) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Doanh thu */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs space-y-2 hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Tổng doanh thu bán hàng</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-bold text-slate-900 tracking-tight tabular-nums">
            {totalRevenue.toLocaleString("vi-VN")}₫
          </p>
          <div className="flex items-center space-x-1.5 text-[11px] text-slate-500">
            <span className="inline-flex items-center text-emerald-600 font-semibold">
              <TrendingUp className="w-3 h-3 mr-0.5" /> +100%
            </span>
            <span>từ {orders.length} đơn phát sinh</span>
          </div>
        </div>

        {/* Tổng số đơn */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs space-y-2 hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Tổng số đơn hàng</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-bold text-slate-900 tracking-tight tabular-nums">
            {orders.length}
          </p>
          <div className="flex items-center space-x-2 text-[11px] text-slate-500">
            <span className="text-emerald-600 font-semibold">{deliveredOrders} đã giao</span>
            <span>•</span>
            <span className="text-blue-600 font-semibold">{shippingOrders} đang giao</span>
          </div>
        </div>

        {/* Tỷ lệ hoàn hàng */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs space-y-2 hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Tỷ lệ hoàn trả hàng</span>
            <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <TrendingDown className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-bold text-slate-900 tracking-tight tabular-nums">
            {returnRate}%
          </p>
          <div className="flex items-center space-x-1.5 text-[11px] text-slate-500">
            <span className="text-rose-600 font-semibold">{returnedOrders} đơn hoàn</span>
            <span>•</span>
            <span>Tỷ lệ thành công: {successRate}%</span>
          </div>
        </div>

        {/* Hội thoại & Fanpage */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs space-y-2 hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Hội thoại tương tác</span>
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-bold text-slate-900 tracking-tight tabular-nums">
            {conversations.length}
          </p>
          <div className="flex items-center space-x-1.5 text-[11px] text-slate-500">
            <span className="font-semibold text-slate-700">{channels.length} Fanpage</span>
            <span>•</span>
            <span>{products.length} mã sản phẩm</span>
          </div>
        </div>
      </div>

      {/* Grid: Recent Orders (Dense Table) & Quick Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Orders Summary Table (2 cols) */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col">
          <div className="p-3.5 border-b border-slate-200/90 flex items-center justify-between bg-slate-50/50">
            <div className="flex items-center space-x-2">
              <ShoppingBag className="w-4 h-4 text-slate-700" />
              <h2 className="text-xs font-bold text-slate-900">Đơn hàng mới nhất</h2>
            </div>
            <Link
              href="/orders"
              className="text-xs text-blue-600 hover:text-blue-700 font-semibold flex items-center space-x-1 transition-colors"
            >
              <span>Xem tất cả</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {orders.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              Chưa có phát sinh đơn hàng nào
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200/90 text-slate-600 font-semibold">
                  <tr>
                    <th className="py-2.5 px-3.5">Mã đơn</th>
                    <th className="py-2.5 px-3">Khách hàng</th>
                    <th className="py-2.5 px-3">Điện thoại</th>
                    <th className="py-2.5 px-3 text-right">Tổng COD</th>
                    <th className="py-2.5 px-3.5 text-center">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.slice(0, 8).map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 px-3.5 font-mono font-bold text-blue-600">
                        {o.code || (o as any).orderCode || `#DH-${o.id.slice(-4)}`}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center space-x-2">
                          <CustomerAvatar
                            name={o.customerName}
                            avatar={o.customerAvatar}
                            customerId={o.customerId}
                            sizeClassName="w-6 h-6"
                            showBadge={false}
                            clickable={false}
                          />
                          <span className="font-semibold text-slate-900 truncate max-w-[140px]">
                            {o.customerName}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-600 tabular-nums">
                        {o.customerPhone || "-"}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-900 tabular-nums">
                        {(o.codAmount ?? o.totalAmount ?? 0).toLocaleString("vi-VN")}₫
                      </td>
                      <td className="py-2.5 px-3.5 text-center">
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
          <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs space-y-3">
            <h3 className="text-xs font-bold text-slate-900 flex items-center space-x-2">
              <Boxes className="w-4 h-4 text-blue-600" />
              <span>Thao tác nhanh</span>
            </h3>
            <div className="grid grid-cols-1 gap-2">
              <Link
                href="/conversations"
                className="p-2.5 rounded-lg border border-slate-200 hover:border-blue-500 hover:bg-blue-50/40 transition-all flex items-center justify-between group"
              >
                <div>
                  <p className="text-xs font-bold text-slate-900 group-hover:text-blue-600">
                    Tạo đơn POS trong chat
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Lên đơn tức thì khi tư vấn khách
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all" />
              </Link>

              <Link
                href="/products"
                className="p-2.5 rounded-lg border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/40 transition-all flex items-center justify-between group"
              >
                <div>
                  <p className="text-xs font-bold text-slate-900 group-hover:text-emerald-700">
                    Quản lý kho hàng & Giá
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {products.length} sản phẩm đang sẵn hàng
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all" />
              </Link>

              <Link
                href="/settings"
                className="p-2.5 rounded-lg border border-slate-200 hover:border-slate-400 hover:bg-slate-50 transition-all flex items-center justify-between group"
              >
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Cấu hình Fanpage & Token
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Đồng bộ Webhook Meta Graph API
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:translate-x-0.5 transition-all" />
              </Link>
            </div>
          </div>

          {/* Connected Fanpages Summary */}
          <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900">Fanpage kết nối</h3>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold border border-blue-200">
                {channels.length} trang
              </span>
            </div>
            <div className="space-y-1.5">
              {channels.map((ch) => (
                <div
                  key={ch.id}
                  className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-200/70 text-xs"
                >
                  <div className="flex items-center space-x-2 truncate">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <span className="font-semibold text-slate-800 truncate">{ch.name}</span>
                  </div>
                  <span className="text-[10px] text-slate-400 font-mono shrink-0">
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
