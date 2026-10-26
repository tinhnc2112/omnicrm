"use client";

import React from "react";
import { useCrmStore } from "@/stores/useCrmStore";

export default function DashboardPage() {
  const { orders, products, conversations } = useCrmStore();

  const totalRevenue = orders.reduce(
    (sum, o) => sum + (o.totalAmount ?? o.codAmount ?? 0),
    0
  );
  const deliveredOrders = orders.filter((o) => o.status === "DELIVERED").length;
  const returnedOrders = orders.filter((o) => o.status === "RETURNED").length;
  const returnRate =
    orders.length > 0 ? ((returnedOrders / orders.length) * 100).toFixed(1) : "0.0";

  return (
    <div className="min-h-[calc(100vh-48px)] bg-zinc-50 p-6 space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-base font-semibold text-zinc-900 tracking-tight">
          Báo cáo Tổng quan
        </h1>
        <p className="text-xs text-zinc-500">
          Chỉ số kinh doanh, doanh số bán hàng và hiệu suất xử lý đơn
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-lg border border-zinc-200 space-y-1">
          <span className="text-xs text-zinc-500">Tổng doanh thu</span>
          <p className="text-xl font-semibold text-zinc-900">
            {totalRevenue.toLocaleString("vi-VN")}₫
          </p>
          <span className="text-[11px] text-zinc-400">Từ {orders.length} đơn hàng</span>
        </div>

        <div className="bg-white p-4 rounded-lg border border-zinc-200 space-y-1">
          <span className="text-xs text-zinc-500">Tổng số đơn hàng</span>
          <p className="text-xl font-semibold text-zinc-900">{orders.length}</p>
          <span className="text-[11px] text-zinc-400">{deliveredOrders} đơn đã giao thành công</span>
        </div>

        <div className="bg-white p-4 rounded-lg border border-zinc-200 space-y-1">
          <span className="text-xs text-zinc-500">Tỷ lệ hoàn hàng</span>
          <p className="text-xl font-semibold text-zinc-900">{returnRate}%</p>
          <span className="text-[11px] text-zinc-400">{returnedOrders} đơn bị hoàn trả</span>
        </div>

        <div className="bg-white p-4 rounded-lg border border-zinc-200 space-y-1">
          <span className="text-xs text-zinc-500">Cuộc hội thoại</span>
          <p className="text-xl font-semibold text-zinc-900">{conversations.length}</p>
          <span className="text-[11px] text-zinc-400">
            {products.length} sản phẩm đang có trong kho
          </span>
        </div>
      </div>

      {/* Orders Summary Table */}
      <div className="bg-white rounded-lg border border-zinc-200 overflow-hidden">
        <div className="p-3 border-b border-zinc-200">
          <h2 className="text-xs font-semibold text-zinc-900">Đơn hàng gần đây</h2>
        </div>

        {orders.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-400">
            Chưa có phát sinh đơn hàng nào
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50/70 border-b border-zinc-200 text-zinc-500 font-medium">
              <tr>
                <th className="py-2.5 px-4">Mã đơn</th>
                <th className="py-2.5 px-4">Khách hàng</th>
                <th className="py-2.5 px-4">Số điện thoại</th>
                <th className="py-2.5 px-4">Giá trị (COD)</th>
                <th className="py-2.5 px-4">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {orders.slice(0, 10).map((o) => (
                <tr key={o.id} className="hover:bg-zinc-50/50">
                  <td className="py-2.5 px-4 font-mono font-medium text-zinc-900">
                    {o.code || (o as any).orderCode || `#DH-${o.id.slice(-4)}`}
                  </td>
                  <td className="py-2.5 px-4 text-zinc-900">{o.customerName}</td>
                  <td className="py-2.5 px-4 text-zinc-600">{o.customerPhone || "-"}</td>
                  <td className="py-2.5 px-4 font-medium text-zinc-900">
                    {(o.codAmount ?? o.totalAmount ?? 0).toLocaleString("vi-VN")}₫
                  </td>
                  <td className="py-2.5 px-4">
                    <span className="text-[11px] px-2 py-0.5 rounded bg-zinc-100 text-zinc-700">
                      {o.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
