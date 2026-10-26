"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  MessageSquare,
  Package,
  BarChart3,
  Boxes,
  Settings,
  Bell,
  ChevronDown,
  Layers,
  Plus,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { ConnectChannelModal } from "@/components/modals/ConnectChannelModal";

export function AppNavbar() {
  const pathname = usePathname();
  const { channels, selectedChannelId, setSelectedChannelId } = useCrmStore();
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);

  const navItems = [
    { href: "/conversations", label: "Hội thoại", icon: MessageSquare, badge: 7 },
    { href: "/pages", label: "Trang & Gộp", icon: Layers },
    { href: "/orders", label: "Đơn hàng", icon: Package, badge: 12 },
    { href: "/dashboard", label: "Báo cáo & Ads", icon: BarChart3 },
    { href: "/products", label: "Kho & Sản phẩm", icon: Boxes },
    { href: "/settings", label: "Cấu hình", icon: Settings },
  ];

  return (
    <>
      <header className="h-14 bg-white border-b border-gray-200 flex items-center justify-between px-4 z-40 select-none shadow-xs">
        {/* Left: Brand & Omnichannel Switcher */}
        <div className="flex items-center space-x-3.5">
          <Link href="/conversations" className="flex items-center space-x-2 group">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white font-bold text-base shadow-sm group-hover:scale-105 transition-transform">
              ⚡
            </div>
            <div>
              <div className="flex items-center space-x-1.5">
                <span className="font-extrabold text-gray-900 tracking-tight text-sm">
                  OmniCRM & POS
                </span>
                <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                  Pancake + Poscake
                </span>
              </div>
              <p className="text-[10px] text-gray-500 leading-none">
                Quản lý Đa Kênh FB & Zalo OA
              </p>
            </div>
          </Link>

          {/* Channel Selector Dropdown */}
          <div className="flex items-center space-x-1.5">
            <div className="flex items-center bg-gray-100 hover:bg-gray-200/80 rounded-md px-2.5 py-1.5 text-xs font-medium text-gray-700 transition-colors border border-gray-200/70">
              <Layers className="w-3.5 h-3.5 text-blue-600 mr-1.5 shrink-0" />
              <select
                value={selectedChannelId}
                onChange={(e) => setSelectedChannelId(e.target.value)}
                className="bg-transparent border-none outline-hidden cursor-pointer pr-3 font-bold text-gray-800 text-xs"
              >
                <option value="ALL">🌐 Tất cả kênh ({channels.length} Fanpage & OA)</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.platform === "FACEBOOK" ? "📘 FB: " : "💬 Zalo: "} {ch.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Quick Button: + Thêm Kênh */}
            <button
              onClick={() => setIsConnectModalOpen(true)}
              className="p-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-md border border-blue-200 text-xs font-bold flex items-center space-x-1 transition-colors"
              title="Thêm kênh kết nối mới (Facebook, Zalo, Shopee...)"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden xl:inline text-[11px]">+ Thêm Kênh</span>
            </button>
          </div>
        </div>

        {/* Center: Main Navigation */}
        <nav className="flex items-center space-x-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all relative ${
                  isActive
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
                {item.badge && (
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold leading-tight ${
                      isActive ? "bg-white text-blue-700" : "bg-red-500 text-white"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Right: Agent Status & Profile */}
        <div className="flex items-center space-x-3 text-xs">
          {/* Real-time Sales Online Badge */}
          <div className="hidden md:flex items-center space-x-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-full text-[11px] font-medium">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>4 Sale Online</span>
          </div>

          {/* Notifications */}
          <button
            title="Thông báo mới"
            className="relative p-1.5 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-full transition-colors"
          >
            <Bell className="w-4 h-4" />
            <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full"></span>
          </button>

          {/* User Card */}
          <div className="flex items-center space-x-2 pl-2 border-l border-gray-200">
            <img
              src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80"
              alt="User avatar"
              className="w-7 h-7 rounded-full object-cover ring-1 ring-blue-500"
            />
            <div className="text-left leading-tight hidden lg:block">
              <p className="font-semibold text-gray-800 text-xs">Nguyễn Hoàng</p>
              <span className="text-[10px] font-medium text-emerald-600">Admin & Sale Lead</span>
            </div>
          </div>
        </div>
      </header>

      {/* Connect Channel Modal */}
      <ConnectChannelModal
        isOpen={isConnectModalOpen}
        onClose={() => setIsConnectModalOpen(false)}
      />
    </>
  );
}
