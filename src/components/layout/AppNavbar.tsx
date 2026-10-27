"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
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
    { href: "/conversations", label: "Hội thoại" },
    { href: "/orders", label: "Đơn hàng" },
    { href: "/products", label: "Kho & Sản phẩm" },
    { href: "/pages", label: "Gộp trang" },
    { href: "/dashboard", label: "Báo cáo" },
    { href: "/settings", label: "Cài đặt" },
  ];

  return (
    <>
      <header className="h-14 bg-white border-b border-zinc-200/90 flex items-center justify-between px-4 z-40 select-none">
        {/* Left: Brand & Page Filter */}
        <div className="flex items-center space-x-3">
          <Link href="/conversations" className="flex items-center space-x-2.5 group">
            <div className="w-7 h-7 rounded-lg bg-zinc-900 flex items-center justify-center text-white font-bold text-xs shadow-2xs group-hover:bg-zinc-800 transition-colors">
              M
            </div>
            <div className="flex flex-col">
              <span className="font-bold text-zinc-950 tracking-tight text-sm leading-none">
                MTCRM
              </span>
              <span className="text-[10px] text-zinc-400 font-medium tracking-wide uppercase mt-0.5">
                Omnichannel POS
              </span>
            </div>
          </Link>

          {/* Clean Channel Selector */}
          <div className="flex items-center space-x-1.5 pl-3 border-l border-zinc-200">
            <select
              value={selectedChannelId}
              onChange={(e) => setSelectedChannelId(e.target.value)}
              className="bg-zinc-50 hover:bg-zinc-100 border border-zinc-200 rounded-lg px-2.5 py-1.5 text-xs text-zinc-800 font-medium outline-hidden cursor-pointer transition-colors"
            >
              <option value="ALL">🌐 Tất cả trang ({channels.length})</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  📄 {ch.name}
                </option>
              ))}
            </select>

            <button
              onClick={() => setIsConnectModalOpen(true)}
              className="px-2.5 py-1.5 bg-zinc-50 hover:bg-zinc-100 text-zinc-700 hover:text-zinc-950 rounded-lg border border-zinc-200 text-xs font-semibold transition-all active:scale-[0.98] cursor-pointer"
              title="Thêm kết nối mới"
            >
              + Kết nối
            </button>
          </div>
        </div>

        {/* Center: Navigation Links */}
        <nav className="flex items-center space-x-1 bg-zinc-100/70 p-1 rounded-xl border border-zinc-200/60">
          {navItems.map((item) => {
            const isActive = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3 py-1.5 rounded-lg text-xs transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] ${
                  isActive
                    ? "bg-zinc-900 text-white font-semibold shadow-2xs"
                    : "text-zinc-600 hover:text-zinc-900 hover:bg-white/80 font-medium"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Right: User & Status */}
        <div className="flex items-center space-x-3 text-xs">
          <div className="flex items-center space-x-1.5 px-2 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-medium text-[11px]">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span>Đang trực tuyến</span>
          </div>

          <div className="flex items-center space-x-2 pl-2 border-l border-zinc-200">
            <div className="w-7 h-7 rounded-full bg-zinc-900 text-white font-bold text-xs flex items-center justify-center shadow-2xs">
              A
            </div>
            <span className="text-zinc-800 font-semibold hidden sm:inline text-xs">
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
