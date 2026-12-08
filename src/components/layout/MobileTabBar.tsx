"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessagesSquare, ShoppingBasket, Copy, Presentation, Menu } from "lucide-react";

// Thanh tab duoi cung cho dien thoai (chi hien duoi md), 5 muc kieu Pancake:
// Hoi thoai / Don hang / Bai viet / Thong ke / Cai dat.
// "Khach hang" roi khoi thanh tab tu 03/12 (man 1 dot thiet ke lai mobile):
// van vao duoc tu hang "Khach hang" o dau trang Cai dat va tu menu hanh dong
// trong khung chat (man 2). Desktop khong doi (nav tren van du Khach hang).
// Dat sau <main> trong layout, dung sticky bottom-0 de luon hien khi cuon.
// Trang dang nhap khong co thanh nay (giong AppNavbar).
const MOBILE_TABS = [
  { href: "/conversations", label: "Hội thoại", icon: MessagesSquare },
  { href: "/orders", label: "Đơn hàng", icon: ShoppingBasket },
  { href: "/posts", label: "Bài viết", icon: Copy },
  { href: "/reports", label: "Thống kê", icon: Presentation },
  { href: "/settings", label: "Cài đặt", icon: Menu },
];

export function MobileTabBar() {
  const pathname = usePathname();

  // Trang dang nhap khong co thanh dieu huong
  if (pathname === "/login") return null;

  return (
    <nav
      className="sticky bottom-0 z-40 md:hidden bg-white/95 backdrop-blur-xl border-t border-[#D2D2D7] select-none"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      aria-label="Điều hướng chính"
    >
      <div className="flex items-stretch">
        {MOBILE_TABS.map((item) => {
          const isActive = pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={item.href === "/conversations" || item.href === "/orders"}
              className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 min-h-[56px] py-2 cursor-pointer active:scale-[0.98] transition-colors ${
                isActive
                  ? "text-[#0071E3] shadow-[inset_0_2px_0_#0071E3]"
                  : "text-[#6E6E73] hover:text-[#1D1D1F]"
              }`}
              aria-current={isActive ? "page" : undefined}
            >
              <Icon className="w-5 h-5 shrink-0" />
              <span
                className={`text-[11px] leading-none truncate max-w-full px-1 ${
                  isActive ? "font-medium" : "font-normal"
                }`}
              >
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
