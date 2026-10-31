"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  MessageSquare,
  ShoppingBag,
  Boxes,
  Layers,
  BarChart3,
  Settings,
  Plus,
  Globe,
  Radio,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { ConnectChannelModal } from "@/components/modals/ConnectChannelModal";

export function AppNavbar() {
  const pathname = usePathname();
  const { channels, selectedChannelId, setSelectedChannelId, loadAllInitialData } = useCrmStore();
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);

  useEffect(() => {
    loadAllInitialData();
  }, [loadAllInitialData]);

  const navItems = [
    { href: "/conversations", label: "Hội thoại", icon: MessageSquare },
    { href: "/orders", label: "Đơn hàng", icon: ShoppingBag },
    { href: "/products", label: "Kho & Hàng", icon: Boxes },
    { href: "/pages", label: "Gộp trang", icon: Layers },
    { href: "/dashboard", label: "Báo cáo", icon: BarChart3 },
    { href: "/settings", label: "Cài đặt", icon: Settings },
  ];

  return (
    <>
      <header className="h-14 bg-white border-b border-slate-200/90 flex items-center justify-between px-3 sm:px-4 z-40 select-none sticky top-0 shadow-xs">
        {/* Left: Brand & Page Filter */}
        <div className="flex items-center space-x-3">
          <Link href="/conversations" className="flex items-center space-x-2.5 group">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-extrabold text-sm shadow-xs group-hover:bg-blue-700 transition-colors">
              M
            </div>
            <div className="flex flex-col">
              <span className="font-bold text-slate-900 tracking-tight text-sm leading-none">
                MTCRM
              </span>
              <span className="text-[10px] text-blue-600 font-semibold tracking-wide uppercase mt-0.5">
                Omnichannel POS
              </span>
            </div>
          </Link>

          {/* Clean Channel Selector */}
          <div className="flex items-center space-x-1.5 pl-3 border-l border-slate-200">
            <div className="relative flex items-center">
              <Globe className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 pointer-events-none" />
              <select
                value={selectedChannelId}
                onChange={(e) => setSelectedChannelId(e.target.value)}
                className="bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg pl-8 pr-7 py-1.5 text-xs text-slate-800 font-semibold outline-hidden cursor-pointer transition-colors appearance-none"
              >
                <option value="ALL">Tất cả trang ({channels.length})</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={() => setIsConnectModalOpen(true)}
              className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 hover:text-blue-600 rounded-lg border border-slate-200 text-xs font-semibold transition-all active:scale-[0.98] cursor-pointer flex items-center space-x-1 shadow-2xs"
              title="Thêm kết nối mới"
            >
              <Plus className="w-3.5 h-3.5 text-blue-600" />
              <span className="hidden sm:inline">Kết nối</span>
            </button>
          </div>
        </div>

        {/* Center: Navigation Links */}
        <nav className="flex items-center space-x-0.5 bg-slate-100/90 p-1 rounded-xl border border-slate-200/80">
          {navItems.map((item) => {
            const isActive = pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={true}
                className={`px-3 py-1.5 rounded-lg text-xs transition-all duration-200 active:scale-[0.98] flex items-center space-x-1.5 cursor-pointer ${
                  isActive
                    ? "bg-white text-blue-600 font-bold shadow-xs"
                    : "text-slate-600 hover:text-slate-900 hover:bg-white/60 font-medium"
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? "text-blue-600" : "text-slate-500"}`} />
                <span className="hidden md:inline">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Right: User & Status */}
        <div className="flex items-center space-x-2.5 text-xs">
          <div className="flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold text-[11px] shadow-2xs">
            <Radio className="w-3 h-3 text-emerald-600 animate-pulse" />
            <span className="hidden sm:inline">Trực tuyến</span>
          </div>

          <div className="flex items-center space-x-2 pl-2 border-l border-slate-200">
            <div className="w-7 h-7 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center shadow-xs">
              A
            </div>
            <span className="text-slate-800 font-bold hidden sm:inline text-xs">
              Admin
            </span>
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
