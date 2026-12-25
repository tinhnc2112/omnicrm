"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  MessageSquare,
  ShoppingBag,
  Boxes,
  Layers,
  Settings,
  Plus,
  Users,
  Newspaper,
  Scale,
  LogOut,
  Megaphone,
} from "lucide-react";
import { useCrmStore } from "@/stores/useCrmStore";
import { useShallow } from "zustand/react/shallow";
import dynamic from "next/dynamic";

// Lan tai truoc du lieu don hang gan nhat (trang 1) de bam sang tab
// Don hang hien ngay; trang Don hang van tu tai lai khi mo de du
// lieu khong cu.
let lastOrdersPrefetchAt = 0;

const ConnectChannelModal = dynamic(
  () => import("@/components/modals/ConnectChannelModal").then((m) => m.ConnectChannelModal),
  { ssr: false }
);
import { ChannelSelect } from "@/components/layout/ChannelSelect";

export function AppNavbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { channels, selectedChannelId, setSelectedChannelId, loadAllInitialData, fetchOrdersPage } = useCrmStore(
    useShallow((s) => ({ channels: s.channels, selectedChannelId: s.selectedChannelId, setSelectedChannelId: s.setSelectedChannelId, loadAllInitialData: s.loadAllInitialData, fetchOrdersPage: s.fetchOrdersPage }))
  );
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);

  useEffect(() => {
    if (pathname === "/login") return;
    // Chi tai hoi thoai o trang can; don hang khong tai o bootstrap.
    loadAllInitialData(false, {
      includeConversations:
        pathname.startsWith("/conversations") ||
        pathname.startsWith("/dashboard") ||
        pathname.startsWith("/customers"),
    });
  }, [loadAllInitialData, pathname]);

  // Tai truoc trang don hang dau tien luc ranh khi dang o tab khac,
  // toi da 1 lan/phut, de chuyen sang Don hang khong phai cho API.
  useEffect(() => {
    if (pathname === "/login" || pathname.startsWith("/orders")) return;
    if (Date.now() - lastOrdersPrefetchAt < 60_000) return;
    const t = window.setTimeout(() => {
      lastOrdersPrefetchAt = Date.now();
      void fetchOrdersPage({ page: 1, pageSize: 50 });
    }, 2500);
    return () => window.clearTimeout(t);
  }, [fetchOrdersPage, pathname]);

  async function handleLogout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      /* bo qua - van day ve trang dang nhap */
    }
    router.push("/login");
    router.refresh();
  }

  // Trang dang nhap khong co thanh dieu huong
  if (pathname === "/login") return null;

  const navItems = [
    { href: "/conversations", label: "Hội thoại", icon: MessageSquare },
    { href: "/orders", label: "Đơn hàng", icon: ShoppingBag },
    { href: "/products", label: "Kho & Hàng", icon: Boxes },
    { href: "/customers", label: "Khách hàng", icon: Users },
    { href: "/quote-follow-up", label: "Báo giá", icon: Megaphone },
    { href: "/posts", label: "Bài viết", icon: Newspaper },
    { href: "/reports", label: "Đối soát", icon: Scale },
    { href: "/pages", label: "Gộp trang", icon: Layers },
    { href: "/settings", label: "Cài đặt", icon: Settings },
  ];

  return (
    <>
      {/* Topbar desktop — an tren dien thoai tu man 2 (mobile dung header
          rieng cua tung man + thanh tab duoi; nut Dang xuat chuyen xuong
          cuoi trang Cai dat). */}
      <header className="hidden md:flex h-14 bg-white/80 backdrop-blur-xl border-b border-[#D2D2D7]/90 items-center justify-between px-3 sm:px-4 z-40 select-none sticky top-0 shadow-none">
        {/* Left: Brand & Page Filter */}
        <div className="flex items-center space-x-3">
          <Link href="/conversations" className="flex items-center space-x-2.5 group">
            <div className="w-8 h-8 rounded-lg bg-[#0071E3] flex items-center justify-center text-white font-semibold text-sm shadow-none group-hover:bg-[#0077ED] transition-colors">
              M
            </div>
            <div className="hidden sm:flex flex-col">
              <span className="font-semibold text-[#1D1D1F] tracking-tight text-sm leading-none">
                MTCRM
              </span>
              <span className="text-xs text-[#424245] font-medium tracking-wide uppercase mt-0.5">
                Omnichannel POS
              </span>
            </div>
          </Link>

          {/* Clean Channel Selector */}
          <div className="flex items-center space-x-1.5 pl-3 border-l border-[#D2D2D7]">
            <div className="relative flex items-center">
              <ChannelSelect
                value={selectedChannelId}
                onChange={setSelectedChannelId}
                channels={channels}
                allLabel="Tất cả trang"
              />
            </div>

            <button
              onClick={() => setIsConnectModalOpen(true)}
              className="h-9 px-3.5 bg-[#F5F5F7] hover:bg-[#E8E8ED] text-[#424245] hover:text-[#424245] rounded-full text-sm font-medium transition-all active:scale-[0.98] cursor-pointer flex items-center space-x-1 shadow-none"
              title="Thêm kết nối mới"
            >
              <Plus className="w-4 h-4 text-[#424245]" />
              <span className="hidden sm:inline">Kết nối</span>
            </button>
          </div>
        </div>

        {/* Center: Navigation Links (desktop) — tren dien thoai dung
            thanh tab duoi cung (MobileTabBar) thay cho hang nay. */}
        <nav className="hidden md:flex items-center space-x-0.5">
          {navItems.map((item) => {
            const isActive = pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={true}
                className={`h-9 px-3 rounded-full text-sm transition-all duration-200 active:scale-[0.98] flex items-center space-x-1.5 cursor-pointer border ${
                  isActive
                    ? "bg-[#F5F5F7] border-[#D2D2D7] text-[#1D1D1F] font-medium"
                    : "border-transparent text-[#6E6E73] hover:text-[#1D1D1F] font-medium"
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? "text-[#1D1D1F]" : "text-[#6E6E73]"}`} />
                <span className="hidden 2xl:inline">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Right: User & Status */}
        <div className="flex items-center space-x-2.5 text-sm">
          <div className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-emerald-700">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="hidden sm:inline">Trực tuyến</span>
          </div>

          <div className="flex items-center space-x-2 pl-2 border-l border-[#D2D2D7]">
            <div className="w-7 h-7 rounded-full bg-[#0071E3] text-white font-semibold text-xs flex items-center justify-center shadow-none">
              A
            </div>
            <span className="text-[#1D1D1F] font-semibold hidden sm:inline text-sm">
              Admin
            </span>
            <button
              type="button"
              aria-label="Đăng xuất"
              onClick={handleLogout}
              title="Đăng xuất"
              className="h-9 w-9 rounded-full bg-[#F5F5F7] hover:bg-[#E8E8ED] text-[#6E6E73] hover:text-[#1D1D1F] transition-colors active:scale-[0.98] cursor-pointer flex items-center justify-center"
            >
              <LogOut className="w-4 h-4" />
            </button>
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
