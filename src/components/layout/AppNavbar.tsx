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
      <header className="h-12 bg-white border-b border-zinc-200 flex items-center justify-between px-4 z-40 select-none">
        {/* Left: Brand & Page Filter */}
        <div className="flex items-center space-x-3">
          <Link href="/conversations" className="flex items-center space-x-2">
            <div className="w-6 h-6 rounded bg-zinc-900 flex items-center justify-center text-white font-semibold text-xs">
              M
            </div>
            <span className="font-semibold text-zinc-900 tracking-tight text-sm">
              MTCRM
            </span>
          </Link>

          {/* Clean Channel Selector */}
          <div className="flex items-center space-x-1 pl-2 border-l border-zinc-200">
            <select
              value={selectedChannelId}
              onChange={(e) => setSelectedChannelId(e.target.value)}
              className="bg-zinc-50 hover:bg-zinc-100 border border-zinc-200 rounded px-2.5 py-1 text-xs text-zinc-700 font-medium outline-hidden cursor-pointer"
            >
              <option value="ALL">Tất cả trang ({channels.length})</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                </option>
              ))}
            </select>

            <button
              onClick={() => setIsConnectModalOpen(true)}
              className="px-2 py-1 bg-zinc-50 hover:bg-zinc-100 text-zinc-600 hover:text-zinc-900 rounded border border-zinc-200 text-xs font-medium transition-colors cursor-pointer"
              title="Thêm kết nối mới"
            >
              + Kết nối
            </button>
          </div>
        </div>

        {/* Center: Navigation Links */}
        <nav className="flex items-center space-x-1">
          {navItems.map((item) => {
            const isActive = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3 py-1 rounded text-xs transition-colors ${
                  isActive
                    ? "bg-zinc-900 text-white font-medium"
                    : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 font-normal"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Right: User */}
        <div className="flex items-center space-x-2 text-xs">
          <div className="w-6 h-6 rounded-full bg-zinc-200 text-zinc-700 font-medium text-xs flex items-center justify-center">
            A
          </div>
          <span className="text-zinc-700 font-medium hidden sm:inline text-xs">
            Admin
          </span>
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
