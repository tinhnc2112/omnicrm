"use client";

import React, { useState } from "react";
import {
  BarChart3,
  TrendingUp,
  TrendingDown,
  DollarSign,
  PackageCheck,
  RotateCcw,
  Users,
  Target,
  Megaphone,
  Calendar,
  ArrowUpRight,
  Sparkles,
} from "lucide-react";

export default function DashboardPage() {
  const [dateRange, setDateRange] = useState("TODAY");

  // Mock Sales Performance
  const salePerformances = [
    {
      id: "sale-1",
      name: "Nguyễn Hoàng",
      avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80",
      revenue: 6450000,
      ordersClosed: 28,
      closingRate: "87.5%",
      avgOrderValue: 230000,
    },
    {
      id: "sale-2",
      name: "Lê Mai",
      avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&auto=format&fit=crop&q=80",
      revenue: 5120000,
      ordersClosed: 22,
      closingRate: "84.6%",
      avgOrderValue: 232000,
    },
    {
      id: "sale-3",
      name: "Trần Thảo",
      avatar: "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=100&auto=format&fit=crop&q=80",
      revenue: 3280000,
      ordersClosed: 14,
      closingRate: "77.8%",
      avgOrderValue: 234000,
    },
  ];

  // Mock Ads Campaigns
  const adsCampaigns = [
    {
      id: "camp-1",
      name: "Camp FB Ads - Bột hành sấy lạnh 100g/200g (Video Nấu Ăn)",
      cost: 1450000,
      messages: 94,
      costPerMsg: 15400,
      orders: 34,
      revenue: 5100000,
      roas: 3.52,
    },
    {
      id: "camp-2",
      name: "Camp FB Ads - Bột tỏi cô đơn Hải Dương (Tết 2026)",
      cost: 1200000,
      messages: 76,
      costPerMsg: 15700,
      orders: 26,
      revenue: 4420000,
      roas: 3.68,
    },
    {
      id: "camp-3",
      name: "Camp FB Ads - Combo Bột Hành + Bột Tỏi Tiết Kiệm",
      cost: 850000,
      messages: 58,
      costPerMsg: 14600,
      orders: 21,
      revenue: 2950000,
      roas: 3.47,
    },
    {
      id: "camp-4",
      name: "Camp Zalo Ads - Khám Phá Gia Vị Tự Nhiên Sấy Lạnh",
      cost: 600000,
      messages: 32,
      costPerMsg: 18700,
      orders: 11,
      revenue: 1520000,
      roas: 2.53,
    },
  ];

  // 7-day revenue trend for SVG Line Chart
  const trendData = [
    { day: "T2 (20/10)", revenue: 8.5, orders: 38 },
    { day: "T3 (21/10)", revenue: 9.8, orders: 44 },
    { day: "T4 (22/10)", revenue: 11.2, orders: 50 },
    { day: "T5 (23/10)", revenue: 10.4, orders: 46 },
    { day: "T6 (24/10)", revenue: 13.1, orders: 59 },
    { day: "T7 (25/10)", revenue: 15.6, orders: 71 },
    { day: "CN (26/10)", revenue: 14.85, orders: 68 },
  ];

  const maxRev = 18; // Max revenue for scale (triệu VNĐ)
  const chartHeight = 180;
  const chartWidth = 600;

  // Generate points for SVG
  const points = trendData
    .map((item, idx) => {
      const x = (idx / (trendData.length - 1)) * (chartWidth - 60) + 30;
      const y = chartHeight - (item.revenue / maxRev) * (chartHeight - 40) - 20;
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <div className="min-h-[calc(100vh-56px)] bg-[#f8fafc] p-6 space-y-6">
      {/* 1. Header with Date Filter */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-gray-900 tracking-tight flex items-center space-x-2">
            <BarChart3 className="w-5 h-5 text-blue-600" />
            <span>Dashboard Tổng Quan & Hiệu Quả Bán Hàng</span>
          </h1>
          <p className="text-xs text-gray-500">
            Dữ liệu hợp nhất thời gian thực từ Facebook Ads, Zalo OA và Doanh thu Poscake
          </p>
        </div>

        {/* Date Filter */}
        <div className="flex items-center space-x-1.5 bg-white p-1 rounded-lg border border-gray-200 shadow-2xs">
          <Calendar className="w-3.5 h-3.5 text-gray-400 ml-2" />
          <button
            onClick={() => setDateRange("TODAY")}
            className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${
              dateRange === "TODAY"
                ? "bg-blue-600 text-white shadow-2xs"
                : "text-gray-600 hover:text-gray-900"
            }`}
          >
            Hôm nay
          </button>
          <button
            onClick={() => setDateRange("7DAYS")}
            className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${
              dateRange === "7DAYS"
                ? "bg-blue-600 text-white shadow-2xs"
                : "text-gray-600 hover:text-gray-900"
            }`}
          >
            7 ngày qua
          </button>
          <button
            onClick={() => setDateRange("MONTH")}
            className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${
              dateRange === "MONTH"
                ? "bg-blue-600 text-white shadow-2xs"
                : "text-gray-600 hover:text-gray-900"
            }`}
          >
            Tháng 10/2026
          </button>
        </div>
      </div>

      {/* 2. 4 Key KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Doanh thu */}
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">
              Tổng doanh thu
            </span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
              ₫
            </div>
          </div>
          <div className="my-2">
            <h2 className="text-2xl font-black text-gray-900">14.850.000₫</h2>
            <div className="flex items-center space-x-1 text-emerald-600 text-xs font-bold mt-1">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>+18.2% so với hôm qua</span>
            </div>
          </div>
          <p className="text-[10px] text-gray-400">Doanh số tạm tính từ đơn chốt</p>
        </div>

        {/* KPI 2: Số đơn hàng mới */}
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">
              Số đơn hàng mới
            </span>
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <PackageCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="my-2">
            <h2 className="text-2xl font-black text-gray-900">68 đơn</h2>
            <div className="flex items-center space-x-1 text-emerald-600 text-xs font-bold mt-1">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>+12.4% đơn hàng</span>
            </div>
          </div>
          <p className="text-[10px] text-gray-400">Trung bình 2.8 đơn / giờ</p>
        </div>

        {/* KPI 3: Tỷ lệ chốt đơn */}
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">
              Đơn chốt thành công
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Target className="w-4 h-4" />
            </div>
          </div>
          <div className="my-2">
            <h2 className="text-2xl font-black text-emerald-700">58 đơn (85.3%)</h2>
            <div className="flex items-center space-x-1 text-emerald-600 text-xs font-bold mt-1">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Tỷ lệ chốt tăng +4.5%</span>
            </div>
          </div>
          <p className="text-[10px] text-gray-400">Trên tổng 68 khách để lại SĐT</p>
        </div>

        {/* KPI 4: Tỷ lệ hoàn (Bom hàng) */}
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">
              Tỷ lệ hoàn (Bom hàng)
            </span>
            <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <RotateCcw className="w-4 h-4" />
            </div>
          </div>
          <div className="my-2">
            <h2 className="text-2xl font-black text-rose-600">2.1%</h2>
            <div className="flex items-center space-x-1 text-emerald-600 text-xs font-bold mt-1">
              <TrendingDown className="w-3.5 h-3.5" />
              <span>Giảm -0.8% (Mức an toàn)</span>
            </div>
          </div>
          <p className="text-[10px] text-gray-400">Nhờ kiểm tra SĐT blacklist</p>
        </div>
      </div>

      {/* 3. Interactive Line Chart: Doanh số & Số lượng đơn theo ngày */}
      <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-extrabold text-gray-900 flex items-center space-x-2">
              <TrendingUp className="w-4 h-4 text-blue-600" />
              <span>Biểu đồ Tăng trưởng Doanh thu & Số lượng Đơn (7 ngày qua)</span>
            </h2>
            <p className="text-[11px] text-gray-500">
              Đỉnh doanh thu ngày Chủ nhật đạt 15.6 triệu đồng
            </p>
          </div>

          <div className="flex items-center space-x-4 text-xs">
            <div className="flex items-center space-x-1.5 font-semibold text-gray-700">
              <span className="w-3 h-3 rounded-full bg-blue-600 inline-block"></span>
              <span>Doanh thu (Triệu VNĐ)</span>
            </div>
          </div>
        </div>

        {/* SVG Line Chart */}
        <div className="w-full overflow-x-auto pt-2">
          <svg
            viewBox={`0 0 ${chartWidth} ${chartHeight}`}
            className="w-full h-48 select-none"
          >
            {/* Horizontal Grid lines */}
            <line x1="30" y1="20" x2={chartWidth - 30} y2="20" stroke="#f1f5f9" strokeWidth="1" />
            <line x1="30" y1="60" x2={chartWidth - 30} y2="60" stroke="#f1f5f9" strokeWidth="1" />
            <line x1="30" y1="100" x2={chartWidth - 30} y2="100" stroke="#f1f5f9" strokeWidth="1" />
            <line x1="30" y1="140" x2={chartWidth - 30} y2="140" stroke="#f1f5f9" strokeWidth="1" />

            {/* Gradient Area under line */}
            <defs>
              <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2563eb" stopOpacity="0.25" />
                <stop offset="100%" stopColor="#2563eb" stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Area polygon */}
            <polygon
              points={`30,${chartHeight - 20} ${points} ${chartWidth - 30},${chartHeight - 20}`}
              fill="url(#revGrad)"
            />

            {/* Polyline */}
            <polyline
              fill="none"
              stroke="#2563eb"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={points}
            />

            {/* Data points & labels */}
            {trendData.map((d, i) => {
              const x = (i / (trendData.length - 1)) * (chartWidth - 60) + 30;
              const y = chartHeight - (d.revenue / maxRev) * (chartHeight - 40) - 20;

              return (
                <g key={i}>
                  <circle
                    cx={x}
                    cy={y}
                    r="5"
                    fill="#ffffff"
                    stroke="#2563eb"
                    strokeWidth="2.5"
                  />
                  {/* Revenue value pill */}
                  <text
                    x={x}
                    y={y - 10}
                    textAnchor="middle"
                    className="text-[10px] font-extrabold fill-blue-700"
                  >
                    {d.revenue}tr
                  </text>
                  {/* Day label */}
                  <text
                    x={x}
                    y={chartHeight - 5}
                    textAnchor="middle"
                    className="text-[10px] font-semibold fill-gray-400"
                  >
                    {d.day}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* 4. Two Comparison Tables: Top Sales Performance & Ads Campaigns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Table 1: Bảng xếp hạng nhân viên Sale */}
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-gray-900 flex items-center space-x-2">
              <Users className="w-4 h-4 text-blue-600" />
              <span>Hiệu suất Nhân viên Sale (Top Sellers)</span>
            </h2>
            <span className="text-[10px] bg-emerald-50 text-emerald-700 font-bold px-2 py-0.5 rounded border border-emerald-200">
              Xoay vòng Round-robin
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 text-gray-500 font-bold text-[11px] border-b border-gray-200">
                <tr>
                  <th className="py-2.5 px-3">Nhân viên Sale</th>
                  <th className="py-2.5 px-3 text-right">Doanh số</th>
                  <th className="py-2.5 px-3 text-center">Đơn chốt</th>
                  <th className="py-2.5 px-3 text-right">Tỷ lệ chốt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {salePerformances.map((sale, idx) => (
                  <tr key={sale.id} className="hover:bg-gray-50/60">
                    <td className="py-2.5 px-3 flex items-center space-x-2.5">
                      <span className="font-extrabold text-gray-400 w-3">{idx + 1}</span>
                      <img
                        src={sale.avatar}
                        alt={sale.name}
                        className="w-7 h-7 rounded-full object-cover ring-1 ring-gray-200"
                      />
                      <span className="font-bold text-gray-900">{sale.name}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-extrabold text-blue-600">
                      {sale.revenue.toLocaleString("vi-VN")}₫
                    </td>
                    <td className="py-2.5 px-3 text-center font-bold text-gray-800">
                      {sale.ordersClosed} đơn
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <span className="px-2 py-0.5 rounded font-bold text-[10px] bg-emerald-100 text-emerald-800">
                        {sale.closingRate}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Table 2: Bảng hiệu quả chi phí Quảng cáo (Ads Performance) */}
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-gray-900 flex items-center space-x-2">
              <Megaphone className="w-4 h-4 text-purple-600" />
              <span>Hiệu quả Chi phí Quảng cáo (Facebook & Zalo Ads)</span>
            </h2>
            <span className="text-[10px] bg-purple-50 text-purple-700 font-bold px-2 py-0.5 rounded border border-purple-200">
              ROAS Trung bình: 3.3x
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 text-gray-500 font-bold text-[11px] border-b border-gray-200">
                <tr>
                  <th className="py-2.5 px-3">Chiến dịch Ads</th>
                  <th className="py-2.5 px-3 text-right">Chi phí Ads</th>
                  <th className="py-2.5 px-3 text-center">Tin nhắn</th>
                  <th className="py-2.5 px-3 text-right">Doanh thu / ROAS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {adsCampaigns.map((ad) => (
                  <tr key={ad.id} className="hover:bg-gray-50/60">
                    <td className="py-2.5 px-3">
                      <span className="font-bold text-gray-900 block truncate max-w-[200px]">
                        {ad.name}
                      </span>
                      <span className="text-[10px] text-gray-400">
                        {(ad.costPerMsg / 1000).toFixed(1)}k / tin nhắn • {ad.orders} đơn
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-gray-700">
                      {ad.cost.toLocaleString("vi-VN")}₫
                    </td>
                    <td className="py-2.5 px-3 text-center font-bold text-gray-800">
                      {ad.messages}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <span className="font-extrabold text-emerald-600 block">
                        {ad.revenue.toLocaleString("vi-VN")}₫
                      </span>
                      <span className="text-[10px] font-black text-purple-700 bg-purple-50 px-1 py-0.2 rounded border border-purple-200 inline-block">
                        ROAS {ad.roas}x
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
